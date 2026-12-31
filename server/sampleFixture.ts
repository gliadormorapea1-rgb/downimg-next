import fs from 'node:fs/promises';
import path from 'node:path';

export interface SamplePage {
  url: string;
  html: string;
}

export const SAMPLE_FIXTURE_ORIGIN = 'https://heritage-archive.example.org';
export const SAMPLE_FIXTURE_START_URL = `${SAMPLE_FIXTURE_ORIGIN}/`;

const IMAGE_ASSET_MAP: Record<string, { file: string; mime: string }> = {
  '/media/observatory-dome.jpg': {
    file: 'sample_observatory_dome_1798673890482.jpg',
    mime: 'image/jpeg',
  },
  '/media/botanical-fern.jpg': {
    file: 'sample_botanical_fern_1798673891714.jpg',
    mime: 'image/jpeg',
  },
  '/media/coastal-lighthouse.jpg': {
    file: 'sample_coastal_lighthouse_1798673890908.jpg',
    mime: 'image/jpeg',
  },
  '/media/andalusian-courtyard.jpg': {
    file: 'sample_andalusian_courtyard_1798673891509.jpg',
    mime: 'image/jpeg',
  },
  '/media/arabic-manuscript.jpg': {
    file: 'sample_arabic_manuscript_1798673892232.jpg',
    mime: 'image/jpeg',
  },
  '/media/palm-oasis.jpg': {
    file: 'sample_palm_oasis_1798673892667.jpg',
    mime: 'image/jpeg',
  },
};

export function getSamplePages(): Map<string, string> {
  const pages = new Map<string, string>();

  pages.set(
    `${SAMPLE_FIXTURE_ORIGIN}/`,
    `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Universal Heritage Archive — Collections</title>
</head>
<body>
  <header>
    <nav>
      <a href="/science">Science & Astronomy</a>
      <a href="/botany">Botany Collection</a>
      <a href="/maritime">Maritime Heritage</a>
      <a href="/ar/architecture">العمارة التراثية</a>
      <a href="/ar/manuscripts">المخطوطات والوثائق</a>
      <a href="/ar/oases">الطبيعة والواحات</a>
    </nav>
  </header>
  <main>
    <section>
      <h1>Featured Archive Highlights</h1>
      <figure>
        <img src="/media/observatory-dome.jpg" alt="Copper astronomical observatory dome" title="Highland Observatory 1908" />
        <figcaption>Historic copper-clad astronomical observatory dome photographed during twilight observations above the mountain ridge.</figcaption>
      </figure>
      <p>Constructed from riveted stone masonry and weathered copper plates, the dome shelters a classic refracting telescope still used for archival sky surveys.</p>
    </section>
    <img class="site-logo" width="32" height="32" src="/media/logo-icon.png" alt="Archive logo" />
    <a rel="next" href="/science">Next Collection Page</a>
  </main>
</body>
</html>`
  );

  pages.set(
    `${SAMPLE_FIXTURE_ORIGIN}/science`,
    `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Science &amp; Astronomy — Heritage Archive</title>
</head>
<body>
  <main>
    <section>
      <h1>Science &amp; Astronomy</h1>
      <figure>
        <img src="/media/observatory-dome.jpg" alt="Mountain observatory dome at dusk" />
        <figcaption>Duplicate cross-reference of the highland observatory dome archived under the Astronomy catalog.</figcaption>
      </figure>
      <p>This plate is referenced in both the main highlights index and the Astronomy catalog to demonstrate multi-page occurrence tracking and hash deduplication.</p>
      <a href="/botany">Continue to Botany</a>
    </section>
  </main>
</body>
</html>`
  );

  pages.set(
    `${SAMPLE_FIXTURE_ORIGIN}/botany`,
    `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Botany Collection — Pressed Flora</title>
</head>
<body>
  <main>
    <section>
      <h2>Botanical Specimens</h2>
      <div class="specimen-card">
        <picture>
          <source srcset="/media/botanical-fern.jpg 1200w" type="image/jpeg" />
          <img src="/media/botanical-fern-small.jpg" data-src="/media/botanical-fern.jpg" alt="Royal Fern Osmunda regalis mounted on archival paper" />
        </picture>
        <div class="image-caption">Pressed Osmunda regalis (Royal Fern) specimen mounted on cotton rag herbarium sheet, catalogued June 1924.</div>
        <p>Collected from the Lake District and preserved under diffused natural light to record frond venation and spore distribution.</p>
      </div>
      <a href="/maritime">Next: Maritime Heritage</a>
    </section>
  </main>
</body>
</html>`
  );

  pages.set(
    `${SAMPLE_FIXTURE_ORIGIN}/maritime`,
    `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Maritime Heritage — Coastal Beacons</title>
</head>
<body>
  <main>
    <section>
      <h2>Coastal Lighthouses</h2>
      <div class="gallery-entry">
        <img src="/media/coastal-lighthouse.jpg" alt="Whitewashed stone lighthouse perched on dark volcanic sea cliffs under overcast sky" title="North Headland Beacon" />
      </div>
      <p>Built to guide North Atlantic fishing fleets through winter fog, this masonry lighthouse remains a landmark along the basalt headland.</p>
      <a href="/ar/architecture">Arabic Collections</a>
    </section>
  </main>
</body>
</html>`
  );

  pages.set(
    `${SAMPLE_FIXTURE_ORIGIN}/ar/architecture`,
    `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>العمارة التراثية — أرشيف التراث</title>
</head>
<body>
  <main>
    <section>
      <h1>العمارة التراثية</h1>
      <figure>
        <img src="/media/andalusian-courtyard.jpg" alt="فناء أندلسي بأقواس حجرية وبركة رخامية" title="فناء الأقواس والبركة" />
        <figcaption>فناء تاريخي بأقواس حجرية منحوتة وبركة مائية رخامية تعكس ضوء الظهيرة والظلال الهندسية.</figcaption>
      </figure>
      <p>تجسد هذه العمارة التوازن بين الضوء والظل واستخدام المياه كعنصر تبريد طبيعي وجمال بصري داخل الفناء الداخلي.</p>
      <a href="/ar/manuscripts">المخطوطات والوثائق</a>
    </section>
  </main>
</body>
</html>`
  );

  pages.set(
    `${SAMPLE_FIXTURE_ORIGIN}/ar/manuscripts`,
    `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>المخطوطات والوثائق — أرشيف التراث</title>
</head>
<body>
  <main>
    <section>
      <h2>المخطوطات والوثائق</h2>
      <div class="manuscript-box">
        <img data-lazy-src="/media/arabic-manuscript.jpg" alt="مخطوطة أثرية مزخرفة بالذهب واللازورد" />
        <span class="caption">صفحة من مخطوطة أثرية محفوظة على رقّ مصنوع يدوياً مع إطار زخرفي مذهّب بلون اللازورد على طاولة خشبية داكنة.</span>
      </div>
      <p>توضح الصورة أساليب الحفظ المتحفي الحديثة للمخطوطات الورقية والرقوق التاريخية تحت إضاءة موجهة منخفضة الحرارة.</p>
      <a href="/ar/oases">الطبيعة والواحات</a>
    </section>
  </main>
</body>
</html>`
  );

  pages.set(
    `${SAMPLE_FIXTURE_ORIGIN}/ar/oases`,
    `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>الطبيعة والواحات — أرشيف التراث</title>
</head>
<body>
  <main>
    <section>
      <h2>الطبيعة والواحات</h2>
      <article>
        <img src="/media/palm-oasis.jpg" alt="واحة نخيل بجانب عمارة طينية تقليدية وقناة ري عاكسة" title="واحة النخيل والبيوت الطينية" />
        <p>تُظهر هذه اللقطة التناغم بين بساتين النخيل وقنوات الري التقليدية والمباني الطينية المجاورة للجبال الصخرية وقت الغروب.</p>
      </article>
    </section>
  </main>
</body>
</html>`
  );

  return pages;
}

// 1x1 transparent PNG for testing icon/dimension filtering
const TINY_ICON_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

export async function readSampleAsset(url: string): Promise<{ buffer: Buffer; mime: string } | null> {
  try {
    const parsed = new URL(url);
    if (parsed.pathname === '/media/logo-icon.png') {
      return { buffer: TINY_ICON_PNG, mime: 'image/png' };
    }
    const entry = IMAGE_ASSET_MAP[parsed.pathname];
    if (!entry) return null;
    const diskPath = path.resolve(process.cwd(), 'src', 'assets', 'images', entry.file);
    const buffer = await fs.readFile(diskPath);
    return { buffer, mime: entry.mime };
  } catch {
    return null;
  }
}

export function getSampleRobotsTxt(): string {
  return `User-agent: *\nDisallow: /private/\nAllow: /\n`;
}
