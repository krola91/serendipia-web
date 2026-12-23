// Letras imantadas: cada una cuelga de un muelle y la atrae el cursor (o, en reposo, un punto que deriva).

interface Letter {
  element: HTMLElement;
  homeX: number;
  homeY: number;
  x: number;
  y: number;
  angle: number;
  lift: number;
  speedX: number;
  speedY: number;
  speedAngle: number;
  speedLift: number;
  painted: boolean;
  shade: string;
}

interface Options {
  hero: HTMLElement;
  title: HTMLElement;
  rings: HTMLElement;
  motion: MediaQueryList;
  signal: AbortSignal;
  isVisible: () => boolean;
}

// Con estos valores el muelle rebota cerca de un 20 % y se asienta en unos 0,6 s.
const STIFFNESS = 260;
const DAMPING = 15;
const MAX_STEP = 1 / 120;
// Tiempo mínimo que dura la expulsión, para que un clic rápido también se vea.
const FLING_MS = 240;
const INTERACTIVE = "a, button, input, select, textarea, summary";

export function createTitleMagnet({ hero, title, rings, motion, signal, isVisible }: Options) {
  let letters: Letter[] = [];
  let width = 0;
  let height = 0;
  let centerX = 0;
  let centerY = 0;
  let stale = true;
  let frame = 0;
  let previous = 0;
  let onScreen = true;
  let pressed = false;
  let flingUntil = 0;
  let pointer: { x: number; y: number; touch: boolean } | undefined;

  const measure = () => {
    const elements = Array.from(title.querySelectorAll<HTMLElement>(".site-title-letter"));
    if (!elements.length) return;
    if (elements.length !== letters.length || elements[0] !== letters[0].element) {
      // El dibujo va en un hijo: así el navegador guarda la letra ya filtrada y solo mueve la capa.
      elements.forEach((element) => {
        if (element.firstElementChild) return;
        const ink = document.createElement("span");
        ink.className = "hero-ink";
        ink.append(...element.childNodes);
        element.append(ink);
      });
      letters = elements.map((element) => ({
        element, homeX: 0, homeY: 0, x: 0, y: 0, angle: 0, lift: 0,
        speedX: 0, speedY: 0, speedAngle: 0, speedLift: 0, painted: false, shade: "",
      }));
    }
    const origin = hero.getBoundingClientRect();
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
    letters.forEach((letter) => {
      // Giro y escala no mueven el centro: restando el desplazamiento sale la posición de reposo.
      const rect = letter.element.getBoundingClientRect();
      letter.homeX = rect.left + rect.width / 2 - origin.left - letter.x;
      letter.homeY = rect.top + rect.height / 2 - origin.top - letter.y;
      left = Math.min(left, letter.homeX);
      right = Math.max(right, letter.homeX);
      top = Math.min(top, letter.homeY);
      bottom = Math.max(bottom, letter.homeY);
    });
    width = right - left;
    height = bottom - top;
    centerX = (left + right) / 2;
    centerY = (top + bottom) / 2;
    stale = false;
  };

  const paint = (letter: Letter) => {
    const { style, classList } = letter.element;
    const lift = Math.max(0, letter.lift);
    style.transform = `translate3d(${letter.x.toFixed(2)}px, ${letter.y.toFixed(2)}px, 0) rotate(${letter.angle.toFixed(2)}deg) scale(${(1 + letter.lift * 0.16).toFixed(3)})`;
    const lifted = lift > 0.01;
    // A saltos del 4 %: cada cambio obliga a redibujar la letra.
    const shade = lifted ? (Math.round(Math.min(1, lift) * 25) / 25).toFixed(2) : "";
    if (shade !== letter.shade) {
      if (shade) style.setProperty("--lift", shade);
      else style.removeProperty("--lift");
      letter.shade = shade;
    }
    if (lifted !== letter.painted) classList.toggle("is-lifted", lifted);
    letter.painted = lifted;
  };

  const tick = (now: number) => {
    frame = 0;
    if (!shouldRun()) {
      reset();
      return;
    }
    const elapsed = Math.min(0.05, previous ? (now - previous) / 1000 : 1 / 60);
    previous = now;
    if (stale) measure();

    const flinging = pressed || now < flingUntil;
    if (pointer?.touch && !flinging) pointer = undefined;
    const reach = Math.max(width * 0.28, 110);
    const near = pointer !== undefined
      && letters.some(({ homeX, homeY }) => Math.hypot(pointer!.x - homeX, pointer!.y - homeY) < reach * 0.75);
    const magnet = near ? pointer : undefined;

    rings.classList.toggle("is-active", Boolean(magnet));
    rings.classList.toggle("is-repelling", Boolean(magnet) && flinging);
    if (magnet) rings.style.transform = `translate3d(${magnet.x}px, ${magnet.y}px, 0)`;

    // Punto de atracción invisible que recorre la palabra despacio.
    const time = now / 1000;
    const driftX = centerX + width * 0.52 * Math.sin(time * 0.38);
    const driftY = centerY + height * 0.8 * Math.sin(time * 0.61 + 1);

    const steps = Math.max(1, Math.ceil(elapsed / MAX_STEP));
    const step = elapsed / steps;
    letters.forEach((letter) => {
      let goalX = 0, goalY = 0, goalAngle = 0, goalLift = 0;
      const dx = (magnet?.x ?? driftX) - letter.homeX;
      const dy = (magnet?.y ?? driftY) - letter.homeY;
      const distance = Math.hypot(dx, dy) || 1;
      const range = magnet ? reach : Math.max(width * 0.34, 90);
      const force = Math.max(0, 1 - distance / range) ** 1.4;
      if (magnet && flinging) {
        const push = -width * 0.17 * Math.sqrt(force);
        goalX = (dx / distance) * push;
        goalY = (dy / distance) * push;
        goalAngle = -(dx / distance) * 26 * force;
        goalLift = force * 0.7;
      } else if (magnet) {
        // Hasta una décima del ancho; cerca del cursor se frena para que las letras no se amontonen.
        const pull = Math.min(width * 0.1 * force, distance * 0.25);
        goalX = (dx / distance) * pull;
        goalY = (dy / distance) * pull;
        goalAngle = Math.max(-1, Math.min(1, dx / (reach * 0.35))) * 14 * force;
        goalLift = force;
      } else {
        const lean = Math.min(5 * force, distance * 0.1);
        goalX = (dx / distance) * lean;
        goalY = (dy / distance) * lean;
        goalAngle = (dx / distance) * 1.6 * force;
      }
      for (let i = 0; i < steps; i++) {
        letter.speedX += ((goalX - letter.x) * STIFFNESS - letter.speedX * DAMPING) * step;
        letter.speedY += ((goalY - letter.y) * STIFFNESS - letter.speedY * DAMPING) * step;
        letter.speedAngle += ((goalAngle - letter.angle) * STIFFNESS - letter.speedAngle * DAMPING) * step;
        letter.speedLift += ((goalLift - letter.lift) * STIFFNESS - letter.speedLift * DAMPING) * step;
        letter.x += letter.speedX * step;
        letter.y += letter.speedY * step;
        letter.angle += letter.speedAngle * step;
        letter.lift += letter.speedLift * step;
      }
      paint(letter);
    });
    frame = requestAnimationFrame(tick);
  };

  const shouldRun = () => onScreen && isVisible() && !motion.matches && !signal.aborted;

  const reset = () => {
    previous = 0;
    pointer = undefined;
    pressed = false;
    flingUntil = 0;
    stale = true;
    rings.classList.remove("is-active", "is-repelling");
    letters.forEach((letter) => {
      letter.x = letter.y = letter.angle = letter.lift = 0;
      letter.speedX = letter.speedY = letter.speedAngle = letter.speedLift = 0;
      letter.painted = false;
      letter.shade = "";
      letter.element.style.removeProperty("transform");
      letter.element.style.removeProperty("--lift");
      letter.element.classList.remove("is-lifted");
    });
  };

  const refresh = () => {
    stale = true;
    if (!frame && shouldRun()) frame = requestAnimationFrame(tick);
    else if (frame && !shouldRun()) {
      cancelAnimationFrame(frame);
      frame = 0;
      reset();
    }
  };

  const place = (event: PointerEvent) => {
    if (event.target instanceof Element && event.target.closest(INTERACTIVE)) {
      pointer = undefined;
      return;
    }
    const rect = hero.getBoundingClientRect();
    pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top, touch: event.pointerType === "touch" };
  };
  hero.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "touch") place(event);
  }, { signal, passive: true });
  hero.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    place(event);
    if (!pointer) return;
    pressed = true;
    flingUntil = performance.now() + FLING_MS;
  }, { signal, passive: true });
  const release = () => { pressed = false; };
  window.addEventListener("pointerup", release, { signal, passive: true });
  window.addEventListener("pointercancel", release, { signal, passive: true });
  window.addEventListener("blur", release, { signal });
  hero.addEventListener("pointerleave", (event) => {
    if (event.pointerType !== "touch") pointer = undefined;
  }, { signal });

  const viewport = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    refresh();
  });
  viewport.observe(hero);
  signal.addEventListener("abort", () => {
    viewport.disconnect();
    cancelAnimationFrame(frame);
    frame = 0;
    reset();
  }, { once: true });

  return { refresh };
}
