/** Cálculos de las líneas de tendencia y de las barras de error, con las mismas definiciones que Excel. */

export type Fit = { at: (x: number) => number; terms: number[]; r2?: number };

function solve(rows: number[][]): number[] | undefined {
  const n = rows.length, m = rows.map(row => [...row]);
  for (let c = 0; c < n; c++) {
    let best = c;
    for (let r = c+1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[best][c])) best = r;
    if (Math.abs(m[best][c]) < 1e-12) return undefined;
    [m[c],m[best]] = [m[best],m[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const k = m[r][c]/m[c][c]; for (let j = c; j <= n; j++) m[r][j] -= k*m[c][j]; }
  }
  return m.map((row,i) => row[n]/row[i]);
}
/** Mínimos cuadrados de grado `degree`; con `origin` la curva pasa por ese valor en x = 0. */
function polynomial(xs: number[],ys: number[],degree: number,origin?: number): number[] | undefined {
  // Se centra y escala x para que los grados altos y las fechas no pierdan precisión.
  const first = origin === undefined ? 0 : 1, unit = Math.max(1e-9,...xs.map(Math.abs)), mean = first ? 0 : xs.reduce((a,b) => a+b,0)/xs.length/unit;
  const u = xs.map(x => x/unit-mean), v = ys.map(y => y-(origin ?? 0)), powers = Array.from({length:degree+1-first},(_,i) => i+first);
  const local = solve(powers.map(i => [...powers.map(j => u.reduce((sum,x) => sum+x**(i+j),0)),u.reduce((sum,x,k) => sum+v[k]*x**i,0)]));
  if (!local) return undefined;
  const out = Array.from({length:degree+1},() => 0), choose = (n: number,k: number) => { let r = 1; for (let i = 0; i < k; i++) r = r*(n-i)/(i+1); return r; };
  local.forEach((c,k) => { const p = powers[k]; for (let j = 0; j <= p; j++) out[j] += c*choose(p,j)*(-mean)**(p-j)/unit**j; });
  out[0] += origin ?? 0;
  return out;
}
export function fitOf(kind: string,xs: number[],ys: number[],order: number,origin?: number): Fit | undefined {
  const useX = kind === 'log' || kind === 'power', useY = kind === 'exp' || kind === 'power';
  if (useX && xs.some(x => x <= 0) || useY && ys.some(y => y <= 0) || xs.length < 2) return undefined;
  const u = useX ? xs.map(Math.log) : xs, v = useY ? ys.map(Math.log) : ys;
  const terms = polynomial(u,v,kind === 'poly' ? Math.min(order,xs.length-1) : 1,origin !== undefined && !useX ? (useY ? Math.log(origin) : origin) : undefined);
  if (!terms) return undefined;
  const flat = (x: number) => terms.reduce((sum,c,i) => sum+c*x**i,0), mean = v.reduce((a,b) => a+b,0)/v.length;
  const rest = v.reduce((sum,y,i) => sum+(y-flat(u[i]))**2,0), total = v.reduce((sum,y) => sum+(y-mean)**2,0);
  return {terms,r2:total ? 1-rest/total : 1,at:x => { const y = flat(useX ? Math.log(x) : x); return useY ? Math.exp(y) : y; }};
}
const digits = (n: number) => {
  const size = Math.abs(n), text = size && (size >= 1e5 || size < 1e-4) ? n.toExponential(0).replace('e','E').replace(/([+-])(\d)$/,'$10$2') : String(Number(n.toFixed(Math.max(0,Math.min(4,4-Math.floor(Math.log10(Math.max(1,size))))))));
  return text.replace('.',',');
};
const signed = (n: number) => (n < 0 ? ' - ' : ' + ')+digits(Math.abs(n));
export function equationOf(kind: string,fit: Fit) {
  const t = fit.terms, up = (n: number) => String(n).split('').map(c => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(c)]).join('');
  if (kind === 'exp') return 'y = '+digits(Math.exp(t[0]))+'e^('+digits(t[1])+'x)';
  if (kind === 'power') return 'y = '+digits(Math.exp(t[0]))+'x^'+digits(t[1]);
  if (kind === 'log') return 'y = '+digits(t[1])+'ln(x)'+(t[0] ? signed(t[0]) : '');
  return 'y = '+[...t.keys()].reverse().filter(i => i > 0 || t[0]).map((i,n) => (n ? signed(t[i]) : digits(t[i]))+(i > 1 ? 'x'+up(i) : i ? 'x' : '')).join('');
}
export const r2Text = (r2: number) => 'R² = '+digits(r2);

/** Distancias hacia arriba y hacia abajo de cada barra de error. */
export function errorsOf(kind: string,amount: number,values: (number | undefined)[],plus: (number | undefined)[],minus: (number | undefined)[]): { center?: number; spans: [number,number][] } {
  const list = values.filter((v): v is number => v !== undefined), mean = list.reduce((a,b) => a+b,0)/(list.length || 1), spread = Math.sqrt(list.reduce((sum,v) => sum+(v-mean)**2,0)/Math.max(1,list.length-1));
  const same = (n: number) => ({spans:values.map((): [number,number] => [n,n])});
  if (kind === 'cust') return {spans:values.map((_,i) => [plus[i] ?? (plus.length === 1 ? plus[0] ?? 0 : 0),minus[i] ?? (minus.length === 1 ? minus[0] ?? 0 : 0)])};
  if (kind === 'percentage') return {spans:values.map(v => [Math.abs(v ?? 0)*amount/100,Math.abs(v ?? 0)*amount/100])};
  if (kind === 'stdDev') return {...same(spread*amount),center:mean};
  return same(kind === 'stdErr' ? spread/Math.sqrt(list.length || 1) : amount);
}
