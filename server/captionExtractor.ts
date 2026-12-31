import type { CheerioAPI } from 'cheerio';
import type { AnyNode } from 'domhandler';
import { DESCRIPTION_NOT_AVAILABLE, type ConfidenceLevel, type ExtractionMethod } from '../src/types/crawler';

export interface ExtractedCaptionBundle {
  caption: string;
  description: string;
  surroundingContext: string;
  sectionHeading: string;
  pageTitle: string;
  altText: string;
  titleAttr: string;
  extractionMethod: ExtractionMethod;
  confidenceLevel: ConfidenceLevel;
}

const USELESS_ALT_RE = /^(image|img|photo|picture|pic|banner|thumbnail|thumb|logo|icon|dsc|screenshot|untitled|صورة|شعار)[_\-\s0-9]*\.(jpe?g|png|webp|gif|avif|svg)?$|^(img|dsc|pxl|photo|image)[_\-\s]?\d+$/i;

function cleanText(raw: string | undefined | null, maxLen = 600): string {
  if (!raw) return '';
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= maxLen) return collapsed;
  return collapsed.slice(0, maxLen).trim() + '…';
}

function isMeaningfulText(text: string): boolean {
  if (!text) return false;
  const cleaned = text.trim();
  if (cleaned.length < 3) return false;
  if (USELESS_ALT_RE.test(cleaned)) return false;
  return true;
}

function findNearestSectionHeading($: CheerioAPI, node: AnyNode): string {
  const el = $(node);
  // Check enclosing section/article/main/div for its heading
  const ancestors = el.parents('section, article, main, div').toArray();
  for (const anc of ancestors) {
    const prevHeadings = $(anc).children('h1, h2, h3, h4').first();
    if (prevHeadings.length > 0) {
      const txt = cleanText(prevHeadings.text(), 140);
      if (txt) return txt;
    }
  }
  // Walk backwards through preceding siblings of self and immediate parents
  let current = el;
  for (let depth = 0; depth < 4; depth++) {
    let prev = current.prev();
    while (prev.length > 0) {
      if (prev.is('h1, h2, h3, h4, h5, h6')) {
        const txt = cleanText(prev.text(), 140);
        if (txt) return txt;
      }
      const nestedHeading = prev.find('h1, h2, h3, h4').last();
      if (nestedHeading.length > 0) {
        const txt = cleanText(nestedHeading.text(), 140);
        if (txt) return txt;
      }
      prev = prev.prev();
    }
    const parent = current.parent();
    if (!parent.length || parent.is('body, html')) break;
    current = parent;
  }
  const h1 = $('h1').first();
  if (h1.length > 0) {
    return cleanText(h1.text(), 140);
  }
  return '';
}

function countImagesInContainer($: CheerioAPI, el: ReturnType<CheerioAPI>): number {
  return el.find('img').length;
}

function findImageSpecificCaption($: CheerioAPI, img: ReturnType<CheerioAPI>): string {
  // 1. Direct data-caption / data-description attributes on the image
  const attrCap =
    cleanText(img.attr('data-caption')) ||
    cleanText(img.attr('data-description')) ||
    cleanText(img.attr('data-title'));
  if (isMeaningfulText(attrCap)) return attrCap;

  // 2. aria-describedby / aria-labelledby references (safe attribute lookup avoids selector crashes)
  const describedBy = img.attr('aria-describedby') || img.attr('aria-labelledby');
  if (describedBy) {
    const ids = new Set(describedBy.split(/\s+/).filter(Boolean));
    const parts: string[] = [];
    $('[id]').each((_, el) => {
      const elId = $(el).attr('id');
      if (elId && ids.has(elId)) {
        const txt = cleanText($(el).text());
        if (isMeaningfulText(txt)) parts.push(txt);
      }
    });
    if (parts.length > 0) return parts.join(' ');
  }

  // 3. Dedicated caption class inside the smallest single-image wrapper
  const captionSelector =
    '.caption, .image-caption, .img-caption, .photo-caption, .wp-caption-text, .gallery-caption, .media-caption, .figure-caption, [class*="caption"], [itemprop="caption"], [itemprop="description"]';

  let container = img.parent();
  for (let depth = 0; depth < 3; depth++) {
    if (!container.length || container.is('body, html, main, section')) break;
    if (countImagesInContainer($, container) <= 1) {
      const match = container.find(captionSelector).first();
      if (match.length > 0) {
        const text = cleanText(match.text());
        if (isMeaningfulText(text)) return text;
      }
      const nextEl = container.next(captionSelector);
      if (nextEl.length > 0) {
        const text = cleanText(nextEl.text());
        if (isMeaningfulText(text)) return text;
      }
    }
    container = container.parent();
  }
  return '';
}

function findNearbyDescriptiveText($: CheerioAPI, img: ReturnType<CheerioAPI>): string {
  // Unwrap <picture> and <a> wrappers so linked gallery images still find sibling captions
  let anchor = img;
  for (let step = 0; step < 2; step++) {
    const p = anchor.parent();
    if (p.length && (p.is('picture') || p.is('a')) && countImagesInContainer($, p) <= 1) {
      anchor = p;
    } else {
      break;
    }
  }

  // Only trust sibling text inside a tight container dedicated to this single image
  const wrapper = anchor.parent();
  if (!wrapper.length || wrapper.is('body, html, main, article, section')) return '';

  const imgCount = countImagesInContainer($, wrapper);
  if (imgCount <= 1) {
    // Check immediate sibling paragraphs or descriptive spans/divs
    const directCandidates = anchor
      .nextAll('p, div, span, small, em')
      .add(anchor.prevAll('p, span'))
      .toArray();
    for (const node of directCandidates) {
      const candidate = $(node);
      if (candidate.is('nav, footer, header, script, style, button')) continue;
      if (candidate.find('img').length > 0) continue;
      const text = cleanText(candidate.text(), 420);
      if (text.length >= 16 && text.length <= 420 && isMeaningfulText(text)) {
        return text;
      }
    }
  }
  return '';
}

function findSurroundingParagraph($: CheerioAPI, img: ReturnType<CheerioAPI>): string {
  let cursor = img.parent();
  for (let depth = 0; depth < 3; depth++) {
    if (!cursor.length || cursor.is('body, html')) break;
    const prevP = cursor.prev('p');
    const nextP = cursor.next('p');
    for (const candidate of [nextP, prevP]) {
      if (candidate.length > 0) {
        const text = cleanText(candidate.text(), 520);
        if (text.length >= 25 && isMeaningfulText(text)) {
          return text;
        }
      }
    }
    const innerP = cursor.find('p').first();
    if (innerP.length > 0 && countImagesInContainer($, cursor) <= 2) {
      const text = cleanText(innerP.text(), 520);
      if (text.length >= 25 && isMeaningfulText(text)) {
        return text;
      }
    }
    cursor = cursor.parent();
  }
  return '';
}

export function extractImageCaptionContext(
  $: CheerioAPI,
  node: AnyNode,
  pageTitleRaw: string
): ExtractedCaptionBundle {
  const img = $(node);
  const pageTitle = cleanText(pageTitleRaw, 200);
  const rawAlt = cleanText(img.attr('alt'), 300);
  const altText = isMeaningfulText(rawAlt) ? rawAlt : '';
  const rawTitle = cleanText(img.attr('title'), 300);
  const titleAttr = isMeaningfulText(rawTitle) ? rawTitle : '';
  const sectionHeading = findNearestSectionHeading($, node);

  // Collect nearby paragraph text for context even if higher-priority caption exists
  const nearbyText = findNearbyDescriptiveText($, img);
  const surroundingParagraph = findSurroundingParagraph($, img);

  // Priority 1: HTML <figure> and <figcaption>
  let figcaptionText = '';
  const closestFigure = img.closest('figure');
  if (closestFigure.length > 0) {
    const fc = closestFigure.find('figcaption').first();
    if (fc.length > 0) {
      const cleaned = cleanText(fc.text(), 500);
      if (isMeaningfulText(cleaned)) {
        figcaptionText = cleaned;
      }
    }
  }

  // Priority 2: Image-specific caption markup
  const specificCaption = findImageSpecificCaption($, img);

  // Assemble separate fields without inventing anything or duplicating identical prose
  const descriptionSource =
    figcaptionText && specificCaption && specificCaption !== figcaptionText
      ? specificCaption
      : nearbyText || surroundingParagraph || '';

  const contextParts: string[] = [];
  if (
    nearbyText &&
    nearbyText !== figcaptionText &&
    nearbyText !== specificCaption &&
    nearbyText !== descriptionSource
  ) {
    contextParts.push(nearbyText);
  }
  if (
    surroundingParagraph &&
    surroundingParagraph !== figcaptionText &&
    surroundingParagraph !== specificCaption &&
    surroundingParagraph !== nearbyText &&
    surroundingParagraph !== descriptionSource
  ) {
    contextParts.push(surroundingParagraph);
  }
  const surroundingContext = cleanText(contextParts.join(' '), 700);

  // Strict 8-tier extraction priority
  let caption = DESCRIPTION_NOT_AVAILABLE;
  let description = DESCRIPTION_NOT_AVAILABLE;
  let extractionMethod: ExtractionMethod = 'none';
  let confidenceLevel: ConfidenceLevel = 'None';

  if (figcaptionText) {
    caption = figcaptionText;
    description = descriptionSource || figcaptionText;
    extractionMethod = 'figure_figcaption';
    confidenceLevel = 'High';
  } else if (specificCaption) {
    caption = specificCaption;
    description = nearbyText || surroundingParagraph || specificCaption;
    extractionMethod = 'image_specific_caption';
    confidenceLevel = 'High';
  } else if (nearbyText) {
    caption = nearbyText;
    description = nearbyText;
    extractionMethod = 'nearby_descriptive_text';
    confidenceLevel = 'Medium';
  } else if (altText) {
    caption = altText;
    description = surroundingParagraph || altText;
    extractionMethod = 'alt_attribute';
    confidenceLevel = 'Medium';
  } else if (titleAttr) {
    caption = titleAttr;
    description = surroundingParagraph || titleAttr;
    extractionMethod = 'title_attribute';
    confidenceLevel = 'Low';
  } else if (surroundingParagraph) {
    caption = surroundingParagraph;
    description = surroundingParagraph;
    extractionMethod = 'surrounding_paragraph';
    confidenceLevel = 'Low';
  } else if (sectionHeading) {
    caption = sectionHeading;
    description = sectionHeading;
    extractionMethod = 'section_heading';
    confidenceLevel = 'Low';
  } else if (pageTitle) {
    caption = pageTitle;
    description = pageTitle;
    extractionMethod = 'page_title';
    confidenceLevel = 'Low';
  }

  // If image has explicitly no semantic metadata of its own, keep missing description honest
  if (extractionMethod === 'none') {
    caption = DESCRIPTION_NOT_AVAILABLE;
    description = DESCRIPTION_NOT_AVAILABLE;
  }

  return {
    caption,
    description,
    surroundingContext: surroundingContext || '',
    sectionHeading,
    pageTitle,
    altText: rawAlt,
    titleAttr: rawTitle,
    extractionMethod,
    confidenceLevel,
  };
}
