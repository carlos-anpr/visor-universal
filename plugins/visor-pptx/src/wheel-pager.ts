/*
 * La rueda pasa de diapositiva, como en PowerPoint. Un ratón da pasos grandes: uno por diapositiva. Un panel táctil manda
 * muchos pasos pequeños y sigue por inercia: cada gesto cuenta una sola vez.
 */
const NOTCH = 80, GESTURE = 60, PAUSE = 160;

/** Devuelve 1, -1 o 0 (nada que hacer) para cada giro de la rueda. */
export function wheelPager() {
  let sum = 0, last = 0, previous = 0, locked = false;
  return (event: WheelEvent): number => {
    const unit = event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? 800 : 1, delta = event.deltaY*unit, size = Math.abs(delta);
    if (!size || Math.abs(event.deltaX*unit) > size) return 0;
    const fresh = event.timeStamp-last > PAUSE;
    // La inercia sólo frena: si el giro crece, es un impulso nuevo.
    if (fresh || delta*previous < 0 || size > Math.abs(previous)*1.5+4) { sum = 0; locked = false; }
    last = event.timeStamp; previous = delta;
    if (size >= NOTCH) { sum = 0; return Math.sign(delta); }
    if (locked) return 0;
    sum += delta;
    if (Math.abs(sum) < GESTURE) return 0;
    sum = 0; locked = true;
    return Math.sign(delta);
  };
}
