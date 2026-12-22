// Ícones da página inicial em SVG (os mesmos do sistema), sem baixar as fontes de ícones.
import arrowRight from "@fortawesome/fontawesome-free/svgs/solid/arrow-right.svg?raw";
import bars from "@fortawesome/fontawesome-free/svgs/solid/bars.svg?raw";
import check from "@fortawesome/fontawesome-free/svgs/solid/check.svg?raw";
import circleCheck from "@fortawesome/fontawesome-free/svgs/solid/circle-check.svg?raw";
import clock from "@fortawesome/fontawesome-free/svgs/solid/clock.svg?raw";
import drag from "@fortawesome/fontawesome-free/svgs/solid/arrows-left-right.svg?raw";
import eye from "@fortawesome/fontawesome-free/svgs/solid/eye.svg?raw";
import eyeOff from "@fortawesome/fontawesome-free/svgs/solid/eye-slash.svg?raw";
import instagram from "@fortawesome/fontawesome-free/svgs/brands/instagram.svg?raw";
import link from "@fortawesome/fontawesome-free/svgs/solid/link.svg?raw";
import pause from "@fortawesome/fontawesome-free/svgs/solid/pause.svg?raw";
import pen from "@fortawesome/fontawesome-free/svgs/solid/pen.svg?raw";
import rotate from "@fortawesome/fontawesome-free/svgs/solid/rotate.svg?raw";
import whatsapp from "@fortawesome/fontawesome-free/svgs/brands/whatsapp.svg?raw";
import xmark from "@fortawesome/fontawesome-free/svgs/solid/xmark.svg?raw";

const ICONS = { arrowRight, bars, check, circleCheck, clock, drag, eye, eyeOff, instagram, link, pause, pen, rotate, whatsapp, xmark };

export default function Icon({ name }) {
  return <span className="ld-icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[name] }} />;
}
