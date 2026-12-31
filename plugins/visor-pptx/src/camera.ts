import { attr, child, num } from './xml';

/**
 * Giro de cada cámara 3D (latitud, longitud, revolución y distancia en tamaños de la forma; 0 = sin perspectiva).
 * Valores medidos en PowerPoint por el proyecto DeckCraft (github.com/storytold/deckcraft, MIT OR Apache-2.0).
 */
const presets: Record<string,number[]> = {
  orthographicFront:[0,0,0,0], isometricTopUp:[215.52,134.75,240.17,0],
  isometricTopDown:[324.69,45.3,299.88,0], isometricBottomUp:[215.52,134.75,240.17,0],
  isometricBottomDown:[215.36,225.28,119.86,0], isometricLeftUp:[324.94,44.77,0.03,0],
  isometricLeftDown:[144.84,224.73,179.95,0], isometricRightUp:[324.81,44.75,359.98,0],
  isometricRightDown:[144.84,224.73,179.95,0], isometricOffAxis1Left:[17.94,64.06,359.94,0],
  isometricOffAxis1Right:[341.8,25.84,0,0], isometricOffAxis1Top:[238.56,127.22,237.03,0],
  isometricOffAxis2Left:[161.88,205.84,179.98,0], isometricOffAxis2Right:[197.91,244.06,180.06,0],
  isometricOffAxis2Top:[301.42,52.8,302.97,0], isometricOffAxis3Left:[197.95,244.05,180.06,0],
  isometricOffAxis3Right:[161.88,205.84,179.98,0], isometricOffAxis3Bottom:[301.42,52.78,302.98,0],
  isometricOffAxis4Left:[198,205.84,180.05,0], isometricOffAxis4Right:[17.94,64.06,359.94,0],
  isometricOffAxis4Bottom:[121.42,232.75,237,0], perspectiveLeft:[359.91,341.75,0.02,12.14],
  perspectiveRight:[180.27,198.23,179.94,8.02], perspectiveAbove:[18.92,0.38,0.09,16.61],
  perspectiveBelow:[198.83,180.39,179.89,9.31], perspectiveAboveLeftFacing:[320.78,346.02,340.95,11.54],
  perspectiveAboveRightFacing:[219.25,194.14,198.98,9.28], perspectiveContrastingLeftFacing:[190.42,136.41,176.42,12.21],
  perspectiveContrastingRightFacing:[190.52,223.59,183.56,9.53], perspectiveHeroicLeftFacing:[10.89,346.28,2.75,13.22],
  perspectiveHeroicRightFacing:[169.53,194,177.22,8.45], perspectiveHeroicExtremeLeftFacing:[351.98,325.89,357,5.98],
  perspectiveHeroicExtremeRightFacing:[188.39,214.22,182.81,5.26], perspectiveRelaxed:[50.02,0.03,0,11.32],
  perspectiveRelaxedModerately:[34.42,0.33,0.16,11.14]
};

/** Transformación CSS equivalente a la cámara de `a:scene3d`; el navegador hace la perspectiva exacta. */
export function cameraOf(props: Element | undefined,w: number,h: number) {
  const camera = child(child(props,'scene3d'),'camera');
  if (!camera) return '';
  const name = attr(camera,'prst','orthographicFront'), preset = presets[name], own = child(camera,'rot');
  let [lat,lon,rev,distance] = preset ?? [0,0,0,name.startsWith('perspective') ? 11 : 0];
  if (own) { lat = -num(own,'lat')/60000; lon = -num(own,'lon')/60000; rev = num(own,'rev')/60000; }
  if ([lat,lon,rev].every(angle => Math.abs(Math.round(angle/360)*360-angle) < .001)) return '';
  return (distance ? 'perspective('+distance*Math.max(w,h)+'px) ' : '')+'rotateZ('+-rev+'deg) rotateX('+lat+'deg) rotateY('+lon+'deg) ';
}
