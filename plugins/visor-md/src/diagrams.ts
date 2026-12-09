import type { Chart, ChartConfiguration } from 'chart.js';
import createPurifier from 'dompurify';
import { element } from './dom';
import type { Theme } from './contract';

const colors = ['#2563eb', '#159c81', '#ec823d', '#a059d8', '#d84a76', '#68838e'];
const cleanSvg = createPurifier(window);
let queue: Promise<unknown> = Promise.resolve();
let serial = 0;

function showError(block: HTMLElement, message: string) {
  const hint = element('p', 'diagram-error');
  hint.textContent = message;
  block.prepend(hint);
}

export async function renderMermaid(root: ParentNode, theme: Theme, active: () => boolean) {
  await Promise.all([...root.querySelectorAll<HTMLElement>('.uvmd-mermaid-block')].map(block => {
    const source = block.querySelector('code')?.textContent ?? '';
    const job = queue.then(async () => {
      if (!active()) return;
      const id = 'uvmd-diagram-' + ++serial;
      try {
        if (source.length > 50_000 || /(?:^\s*---\s*$|%%\{|\b(?:img|image)\s*:\s*["']?)/im.test(source)) throw new Error();
        const { default: mermaid } = await import('mermaid');
        if (!active()) return;
        mermaid.initialize({
          startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true,
          theme: theme === 'dark' ? 'dark' : 'neutral', htmlLabels: false,
          flowchart: { htmlLabels: false }, fontFamily: 'Segoe UI, system-ui, "Noto Sans", Cantarell, "Liberation Sans", "DejaVu Sans", sans-serif',
          maxTextSize: 50_000, maxEdges: 500,
        });
        const { svg } = await mermaid.render(id, source);
        if (!active()) return;
        const parsed = cleanSvg.sanitize(svg, {
          USE_PROFILES: { svg: true, svgFilters: true },
          FORBID_TAGS: ['foreignObject', 'image', 'a', 'script'],
          FORBID_ATTR: ['href', 'xlink:href'],
          RETURN_DOM_FRAGMENT: true,
        });
        if (!parsed) throw new Error();
        const externalStyle = /@import|url\(\s*['"]?(?!#)/i;
        for (const node of parsed.querySelectorAll('[style]')) {
          if (externalStyle.test(node.getAttribute('style') ?? '')) node.removeAttribute('style');
        }
        for (const style of parsed.querySelectorAll('style')) {
          if (externalStyle.test(style.textContent ?? '')) style.remove();
        }
        if (!parsed.querySelector('svg')) throw new Error();
        block.replaceChildren(parsed);
        block.classList.add('uvmd-rendered');
      } catch {
        if (active()) showError(block, 'No se pudo dibujar el diagrama Mermaid. Revisa su sintaxis.');
      } finally {
        document.getElementById('d' + id)?.remove();
        const temporary = document.getElementById(id);
        if (temporary && !block.contains(temporary)) temporary.remove();
      }
    });
    queue = job.catch(() => undefined);
    return job;
  }));
}

export async function renderCharts(root: ParentNode, theme: Theme, active: () => boolean, snapshot = false): Promise<Chart[]> {
  const blocks = root.querySelectorAll<HTMLElement>('.uvmd-chart-block');
  if (!blocks.length || !active()) return [];
  let chartModule: typeof import('chart.js');
  try { chartModule = await import('chart.js'); }
  catch {
    if (active()) for (const block of blocks) showError(block, 'No se pudo cargar el motor de gráficos.');
    return [];
  }
  if (!active()) return [];
  const { Chart, registerables } = chartModule;
  Chart.register(...registerables);
  const charts: Chart[] = [];
  for (const block of blocks) {
    const raw = block.querySelector('code')?.textContent ?? '';
    let canvas: HTMLCanvasElement | undefined;
    try {
      const config: ChartConfiguration = JSON.parse(raw, (key, value) =>
        ['__proto__', 'constructor', 'prototype'].includes(key) ? undefined : value);
      if (!config || !Chart.registry.controllers.get(config.type) || !Array.isArray(config.data?.datasets)) throw new Error();
      const text = theme === 'dark' ? '#e2e8f0' : '#334155';
      config.options = {
        color: text, borderColor: theme === 'dark' ? '#64748b55' : '#64748b35',
        ...config.options, animation: false, responsive: !snapshot,
      };
      if (!['pie', 'doughnut', 'polarArea', 'radar'].includes(config.type)) {
        const scales = config.options.scales ??= {};
        for (const axis of ['x', 'y']) {
          const scale = scales[axis] ??= {};
          scale.ticks = { color: text, ...scale.ticks };
        }
      }
      for (const [index, dataset] of config.data.datasets.entries()) {
        const color = colors[index % colors.length];
        dataset.backgroundColor ??= ['pie', 'doughnut', 'polarArea'].includes(config.type) ? colors : color + 'b8';
        dataset.borderColor ??= color;
      }
      const box = element('div', 'chart-box');
      canvas = element('canvas', 'chart-canvas');
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', 'Gráfico');
      if (snapshot) { canvas.width = 920; canvas.height = 460; }
      box.append(canvas);
      if (!snapshot) block.append(box);
      const chart = new Chart(canvas, config);
      if (snapshot) {
        try {
          const image = element('img', 'chart-img');
          image.alt = 'Gráfico';
          image.src = canvas.toDataURL('image/png');
          block.replaceChildren(image);
        } finally { chart.destroy(); }
      } else {
        charts.push(chart);
        block.replaceChildren(box);
      }
      block.classList.add('uvmd-rendered');
    } catch {
      if (canvas) { Chart.getChart(canvas)?.destroy(); canvas.parentElement?.remove(); }
      showError(block, 'No se pudo dibujar el gráfico. Revisa la configuración JSON.');
    }
  }
  return charts;
}

