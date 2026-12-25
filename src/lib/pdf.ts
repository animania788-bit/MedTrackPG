import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist';
import type { DocumentPage } from './types';

GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();

export async function extractPdfPages(file: File): Promise<DocumentPage[]> {
  const pdf = await getDocument({ data: await file.arrayBuffer() }).promise;
  const pages: DocumentPage[] = [];
  try {
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const text = content.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (text) pages.push({ pageNumber, text });
      page.cleanup();
    }
    return pages;
  } finally {
    await pdf.destroy();
  }
}

export async function extractTextFilePages(file: File): Promise<DocumentPage[]> {
  const text = (await file.text()).replace(/\r\n?/g, '\n').trim();
  if (!text) return [];
  const pages: DocumentPage[] = [];
  const maxChars = 8000;
  for (let offset = 0, pageNumber = 1; offset < text.length; offset += maxChars, pageNumber++) {
    pages.push({ pageNumber, text: text.slice(offset, offset + maxChars) });
  }
  return pages;
}
