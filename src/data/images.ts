import busImg from '../assets/images/bus.webp';
import campImg from '../assets/images/camp.webp';
import courtyardImg from '../assets/images/courtyard.webp';
import craftsImg from '../assets/images/crafts.webp';
import datesImg from '../assets/images/dates.webp';
import dunesImg from '../assets/images/dunes.webp';
import feastImg from '../assets/images/feast.webp';
import fortImg from '../assets/images/fort.webp';
import oasisImg from '../assets/images/oasis.webp';
import oudImg from '../assets/images/oud.webp';
import palaceImg from '../assets/images/palace.webp';
import qahwaImg from '../assets/images/qahwa.webp';
import railImg from '../assets/images/rail.webp';
import resortImg from '../assets/images/resort.webp';
import seafoodImg from '../assets/images/seafood.webp';

export const IMAGES = {
  bus: busImg,
  camp: campImg,
  courtyard: courtyardImg,
  crafts: craftsImg,
  dates: datesImg,
  dunes: dunesImg,
  feast: feastImg,
  fort: fortImg,
  oasis: oasisImg,
  oud: oudImg,
  palace: palaceImg,
  qahwa: qahwaImg,
  rail: railImg,
  resort: resortImg,
  seafood: seafoodImg,
} as const;

const PATH_MAP: Record<string, string> = {
  '/images/bus.jpg': busImg,
  '/images/camp.jpg': campImg,
  '/images/courtyard.jpg': courtyardImg,
  '/images/crafts.jpg': craftsImg,
  '/images/dates.jpg': datesImg,
  '/images/dunes.jpg': dunesImg,
  '/images/feast.jpg': feastImg,
  '/images/fort.jpg': fortImg,
  '/images/oasis.jpg': oasisImg,
  '/images/oud.jpg': oudImg,
  '/images/palace.jpg': palaceImg,
  '/images/qahwa.jpg': qahwaImg,
  '/images/rail.jpg': railImg,
  '/images/resort.jpg': resortImg,
  '/images/seafood.jpg': seafoodImg,
};

export function resolveImage(path: string | null | undefined): string {
  if (!path) return fortImg;
  if (path.startsWith('data:') || path.startsWith('https://') || path.startsWith('http://')) {
    return path;
  }
  if (PATH_MAP[path]) return PATH_MAP[path];
  const match = path.match(/([a-z]+)\.(?:jpg|jpeg|png|webp)$/i);
  if (match) {
    const key = match[1].toLowerCase() as keyof typeof IMAGES;
    if (key in IMAGES) return IMAGES[key];
  }
  return fortImg;
}
