import { html, renderSlide } from './slide-renderer';
import type { Presentation } from './pptx-parser';
import css from './viewer.css';

const dataUrl = (blob: Blob) => new Promise<string>((resolve,reject) => {
  const reader = new FileReader();
  reader.addEventListener('load',() => resolve(String(reader.result)),{once:true});
  reader.addEventListener('error',() => reject(new Error('No se pudo incorporar una imagen.')),{once:true});
  reader.readAsDataURL(blob);
});

export async function exportHtml(deck: Presentation,title: string) {
  const imageUrls = new Map(await Promise.all([...deck.images].map(async ([path,item]) => [path,await dataUrl(item.blob)] as const)));
  const doc = document.implementation.createHTMLDocument(title);
  doc.documentElement.lang = 'es';
  const charset = doc.createElement('meta');
  charset.setAttribute('charset','utf-8');
  doc.head.prepend(charset);
  const csp = doc.createElement('meta');
  csp.httpEquiv = 'Content-Security-Policy';
  csp.content = "default-src 'none'; style-src 'unsafe-inline'; img-src data:";
  doc.head.append(csp);
  const viewport = doc.createElement('meta');
  viewport.name = 'viewport';
  viewport.content = 'width=device-width, initial-scale=1';
  doc.head.append(viewport);
  const styles = css + '\nbody{margin:0;padding:24px;background:#1a2030}main{display:grid;gap:24px;justify-content:center}svg.uvppt-export-slide{display:block;width:min(calc(100vw - 48px),1200px);height:auto;max-width:100%;background:#fff}';
  const list = doc.createElement('main');
  for (const [i,slide] of deck.slides.entries()) {
    const page = doc.createElementNS('http://www.w3.org/2000/svg','svg');
    page.setAttribute('class','uvppt-export-slide');
    page.setAttribute('viewBox','0 0 '+deck.width+' '+deck.height);
    page.setAttribute('role','img');
    page.setAttribute('aria-label','Diapositiva '+(i+1));
    const content = doc.createElementNS(page.namespaceURI,'foreignObject');
    content.setAttribute('width',String(deck.width));
    content.setAttribute('height',String(deck.height));
    content.append(renderSlide(deck,slide,{imageUrls}));
    page.append(content);
    list.append(page);
  }
  doc.body.append(list);
  const markup = doc.documentElement.outerHTML.replace('</head>',() => '<style>'+styles+'</style></head>');
  return new TextEncoder().encode('<!doctype html>\n'+markup);
}

export async function printSlides(deck: Presentation) {
  const root = html('div','print');
  const fit = Math.min(1040/deck.width,720/deck.height);
  for (const slide of deck.slides) {
    const page = html('div','print-page');
    const frame = html('div','print-frame');
    frame.style.width = deck.width*fit+'px';
    frame.style.height = deck.height*fit+'px';
    const canvas = renderSlide(deck,slide);
    canvas.style.transform = 'scale('+fit+')';
    frame.append(canvas);
    page.append(frame);
    root.append(page);
  }
  document.body.append(root);
  const clean = () => {
    root.remove();
    document.body.classList.remove('uvppt-printing');
    window.removeEventListener('afterprint',clean);
  };
  window.addEventListener('afterprint',clean,{once:true});
  try {
    const sources = new Set([...root.querySelectorAll('image, img')].map(node => node.getAttribute('href') ?? node.getAttribute('src') ?? ''));
    await Promise.all([...sources].filter(Boolean).map(source => {
      const image = new Image();
      image.src = source;
      return image.decode().catch(() => undefined);
    }));
    document.body.classList.add('uvppt-printing');
    window.print();
  } catch (error) {
    clean();
    throw error;
  }
}
