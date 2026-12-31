from __future__ import annotations
from collections import deque
from urllib.parse import urljoin, urlparse, urldefrag
from urllib.robotparser import RobotFileParser
import ipaddress, re, socket, xml.etree.ElementTree as ET
import requests
from bs4 import BeautifulSoup
from utils.site_policy import is_blocked_site

UA = "MediaHarvester/1.1 (+respectful media collection)"
IMAGE_EXTS = {".jpg",".jpeg",".png",".webp",".avif",".gif",".bmp",".svg",".tif",".tiff"}
VIDEO_EXTS = {".mp4",".webm",".mov",".m4v",".mkv",".avi",".mpeg",".mpg",".m3u8",".mpd"}
VIDEO_HOSTS = ("youtube.com","youtu.be","vimeo.com","dailymotion.com","twitch.tv")

def is_video_page(url):
    host = (urlparse(url).hostname or "").lower()
    return any(host == h or host.endswith("." + h) for h in VIDEO_HOSTS)

def classify_url(url):
    path = urlparse(url).path.lower()
    suffix = next((e for e in IMAGE_EXTS | VIDEO_EXTS | {".pdf"} if path.endswith(e)), "")
    if suffix in IMAGE_EXTS: return "image"
    if suffix == ".pdf": return "pdf"
    if suffix in VIDEO_EXTS: return "video"
    return None

def validate_public_url(url):
    p = urlparse(url)
    if p.scheme not in ("http","https") or not p.hostname: return False
    try:
        addresses = socket.getaddrinfo(p.hostname, p.port or (443 if p.scheme == "https" else 80), type=socket.SOCK_STREAM)
        return bool(addresses) and all(ipaddress.ip_address(item[4][0].split("%")[0]).is_global for item in addresses)
    except (OSError, ValueError):
        return False

def _srcset_urls(value, base):
    candidates=[]
    for part in str(value or "").split(","):
        bits=part.strip().split()
        if not bits: continue
        score=0.0
        if len(bits)>1:
            descriptor=bits[1].lower()
            try:
                score=float(descriptor[:-1]) * (100000 if descriptor.endswith("w") else 1) if descriptor.endswith(("w","x")) else 0
            except ValueError: score=0
        candidates.append((score,urljoin(base,bits[0])))
    return [url for _,url in sorted(candidates, key=lambda item:item[0], reverse=True)]

def _safe_get(session, url, **kwargs):
    """Follow only redirects whose destination is not adult-blocked."""
    current = url
    for _ in range(6):
        if is_blocked_site(current):
            return None
        response = session.get(current, allow_redirects=False, **kwargs)
        if response.status_code not in (301, 302, 303, 307, 308):
            return response
        location = response.headers.get("Location")
        response.close()
        if not location:
            return None
        current = urljoin(current, location)
        if is_blocked_site(current):
            return None
    return None


def _sitemaps(root, session, limit=1500):
    p=urlparse(root); origin=f"{p.scheme}://{p.netloc}"
    queue=[origin+"/sitemap.xml",origin+"/sitemap_index.xml"]; seen=set(); pages=[]
    while queue and len(pages)<limit:
        url=queue.pop(0)
        if url in seen: continue
        seen.add(url)
        try:
            response=_safe_get(session,url,timeout=12)
            if response is None: continue
            response.raise_for_status()
            xml=ET.fromstring(response.content)
        except Exception: continue
        for node in xml.iter():
            if node.tag.lower().endswith("loc") and node.text:
                loc=node.text.strip()
                if loc.lower().endswith((".xml",".xml.gz")) and len(queue)<40: queue.append(loc)
                elif urlparse(loc).netloc.lower()==p.netloc.lower(): pages.append(loc)
    return pages[:limit]

def _extract(html, base):
    soup=BeautifulSoup(html,"html.parser"); media=[]; links=[]
    image_attrs=("data-full","data-original","data-zoom-image","data-hi-res-src",
                 "data-large-file","data-src","data-lazy-src","src")
    for el in soup.find_all("img"):
        candidates=[]
        for rank,attr in enumerate(image_attrs):
            value=el.get(attr)
            if value: candidates.append(((1000-rank) if attr in image_attrs[:5] else (300-rank),urljoin(base,str(value).strip())))
        for attr in ("data-original-srcset","data-lazy-srcset","data-srcset","srcset"):
            values=_srcset_urls(el.get(attr),base)
            for index,value in enumerate(values):
                candidates.append((500-index,value))
        if candidates: media.append(max(candidates,key=lambda item:item[0])[1])
    for el in soup.find_all(True):
        tag=el.name.lower()
        if tag=="img": continue
        for attr in ("src","data-src","data-original","data-lazy-src","data-url","data-file","poster","href","data"):
            value=el.get(attr)
            if not value: continue
            target=urljoin(base,str(value).strip())
            if tag=="a" and attr=="href": links.append(target)
            else: media.append(target)
        for attr in ("srcset","data-srcset","data-lazy-srcset","data-original-srcset"):
            media.extend(_srcset_urls(el.get(attr),base)[:1])
        style=el.get("style") or ""
        media.extend(urljoin(base,x.strip().strip(chr(34)+chr(39))) for x in re.findall(r"url\((.*?)\)",style,re.I))
    for style in soup.find_all("style"):
        media.extend(urljoin(base,x.strip().strip(chr(34)+chr(39))) for x in re.findall(r"url\((.*?)\)",style.get_text(" "),re.I))
    for meta in soup.select('meta[property="og:image"],meta[name="twitter:image"],meta[property="twitter:image"]'):
        value=meta.get("content")
        if value: media.append(urljoin(base,value))
    return list(dict.fromkeys(media)),list(dict.fromkeys(links))

def _browser_extract(page,url,scroll_steps):
    page.goto(url,wait_until="domcontentloaded",timeout=30000)
    try: page.wait_for_load_state("networkidle",timeout=5000)
    except Exception: pass
    media=[]; links=[]
    for _ in range(max(1,min(scroll_steps,30))):
        data=page.evaluate("""() => {
          const m=new Set(),l=new Set();
          const add=(v,d=m)=>{if(!v||typeof v!=='string')return;v=v.trim();if(!v||/^(data:|blob:|javascript:)/i.test(v))return;try{d.add(new URL(v,location.href).href)}catch(e){}};
          const bestSrcset = s => {
            if(!s)return null;
            const items=s.split(',').map(x=>x.trim()).filter(Boolean).map(x=>{
              const p=x.split(/\\s+/); const d=p[1]||''; const n=parseFloat(d)||0;
              return {url:p[0],score:d.endsWith('w')?n*100000:n};
            }).sort((a,b)=>b.score-a.score);
            return items.length?items[0].url:null;
          };
          for(const e of document.querySelectorAll('img')) {
            let chosen=null;
            for(const a of ['data-full','data-original','data-zoom-image','data-hi-res-src','data-large-file','data-original-srcset','data-lazy-srcset','data-srcset','srcset','data-src','data-lazy-src']) {
              const v=e.getAttribute(a);
              if(!v)continue;
              chosen=a.toLowerCase().includes('srcset')?bestSrcset(v):v;
              if(chosen)break;
            }
            if(chosen)add(chosen,m); else if(e.currentSrc)add(e.currentSrc,m); else add(e.getAttribute('src'),m);
          }
          for(const e of document.querySelectorAll('source,video,a,iframe,embed,object,input')) {
            const d=e.tagName==='A'?l:m;
            for(const a of ['src','href','poster','data-src','data-original','data-lazy-src','data-url','data-file','data'])add(e.getAttribute(a),d);
            for(const a of ['srcset','data-srcset','data-lazy-srcset'])add(bestSrcset(e.getAttribute(a)),m);
          }
          for(const e of document.querySelectorAll('[style*="url("],style')){const s=e.getAttribute('style')||e.textContent||'';for(const x of s.matchAll(/url\\([\\s\\\\\"']*([^\\s\\\\\"')]+)[\\s\\\\\"']*\\)/gi))add(x[1],m);}
          for(const e of performance.getEntriesByType('resource'))add(e.name,m);
          for(const e of document.querySelectorAll('meta[property="og:image"],meta[name="twitter:image"]'))add(e.content,m);
          return {media:[...m],links:[...l]};
        }""")
        media.extend(data["media"]); links.extend(data["links"])
        old=page.evaluate("document.documentElement.scrollHeight")
        page.evaluate("window.scrollTo(0,document.documentElement.scrollHeight)")
        page.wait_for_timeout(700)
        if page.evaluate("document.documentElement.scrollHeight")==old: break
    return list(dict.fromkeys(media)),list(dict.fromkeys(links))

def scan_site(start_url,selected,max_pages=100,max_depth=2,include_sitemap=True,progress=None,render_js=True,scroll_steps=8,on_discovered=None,respect_robots=True):
    if is_blocked_site(start_url):
        raise ValueError("تم حظر الموقع لأنه مصنف ضمن مواقع المحتوى الإباحي.")
    if not validate_public_url(start_url):
        host=urlparse(start_url).hostname or "(unknown)"
        try:
            socket.getaddrinfo(host,443,type=socket.SOCK_STREAM)
        except socket.gaierror as exc:
            raise ValueError(f"تعذر حل اسم النطاق عبر DNS: {host} — {exc}") from exc
        raise ValueError("الرابط غير صالح أو يشير إلى عنوان محلي/خاص.")
    session=requests.Session(); session.headers.update({"User-Agent":UA})
    root=urlparse(start_url); queue=deque([(start_url,0)]); visited=set(); found={}
    robots=RobotFileParser()
    try:
        rr=_safe_get(session,f"{root.scheme}://{root.netloc}/robots.txt",timeout=8)
        robots.parse(rr.text.splitlines() if rr is not None and rr.ok else [])
    except Exception: robots.parse([])
    if respect_robots:
        if include_sitemap:
            queue.extend((u,0) for u in _sitemaps(start_url,session) if not is_blocked_site(u))
    elif include_sitemap:
        queue.extend((u,0) for u in _sitemaps(start_url,session) if not is_blocked_site(u))
    browser=None; context=None; page=None
    def add_found(media_url,kind,page_url):
        if is_blocked_site(media_url) or is_blocked_site(page_url): return
        if kind not in selected: return
        item={"url":media_url,"kind":kind,"page":page_url}
        if media_url not in found:
            found[media_url]=item
            if on_discovered: on_discovered(item)
    if render_js:
        try:
            from playwright.sync_api import sync_playwright
            browser=sync_playwright().start(); context=browser.chromium.launch(headless=True); page=context.new_page(user_agent=UA)
            def filter_browser_request(route):
                if is_blocked_site(route.request.url): route.abort()
                else: route.continue_()
            page.route("**/*", filter_browser_request)
        except Exception:
            if browser:
                try: browser.stop()
                except Exception: pass
            browser=context=page=None
    try:
        while queue and len(visited)<max_pages:
            url,depth=queue.popleft(); url=urldefrag(url)[0]
            if url in visited or urlparse(url).netloc.lower()!=root.netloc.lower(): continue
            if is_blocked_site(url): continue
            visited.add(url)
            if respect_robots and not robots.can_fetch(UA,url): continue
            if "video" in selected and is_video_page(url):
                add_found(url,"video",url)
            try:
                response=_safe_get(session,url,timeout=25)
                if response is None: continue
                response.raise_for_status()
            except requests.RequestException: continue
            if is_blocked_site(response.url): continue
            direct=classify_url(response.url)
            if direct:
                if direct in selected: add_found(response.url,direct,url)
                continue
            ctype=response.headers.get("Content-Type","").lower()
            if "html" not in ctype and not response.text.lstrip().startswith("<"): continue
            media,links=_extract(response.text,response.url)
            if page:
                try:
                    dynamic_media,dynamic_links=_browser_extract(page,url,scroll_steps)
                    media.extend(dynamic_media); links.extend(dynamic_links)
                except Exception: pass
            for raw in media:
                absolute=urljoin(response.url,raw)
                if is_blocked_site(absolute): continue
                kind=classify_url(absolute)
                if "video" in selected and is_video_page(absolute): kind="video"
                if kind in selected: add_found(absolute,kind,url)
            for raw in links:
                absolute=urldefrag(urljoin(response.url,raw))[0]
                if is_blocked_site(absolute): continue
                kind=classify_url(absolute)
                if kind in selected:
                    add_found(absolute,kind,url)
                elif "video" in selected and is_video_page(absolute):
                    add_found(absolute,"video",url)
                elif depth<max_depth and urlparse(absolute).netloc.lower()==root.netloc.lower() and absolute not in visited:
                    queue.append((absolute,depth+1))
            if progress: progress(len(visited),len(found),url)
    finally:
        if context:
            try: context.close()
            except Exception: pass
        if browser:
            try: browser.stop()
            except Exception: pass
        session.close()
    return list(found.values())
