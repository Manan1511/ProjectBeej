"use client";

import Image from "next/image";
import { useEffect, useState } from "react";

const squad = [
  { image: "squad-lifter-hq.png", name: "The Lifter" },
  { image: "squad-skater-hq.png", name: "The Skater" },
  { image: "himalayan-salt-pepper-mascot-balanced.png", name: "The Striker" },
  { image: "squad-pickleball-hq.png", name: "The Smasher" },
];

const ROTATE_MS = 2800;

function slidePosition(index: number, active: number) {
  const distance = (index - active + squad.length) % squad.length;
  const offset = distance > squad.length / 2 ? distance - squad.length : distance;
  return Math.abs(offset) > 1 ? "hidden" : String(offset);
}

export function MascotCarousel() {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => setActive((current) => (current + 1) % squad.length), ROTATE_MS);
    return () => clearInterval(timer);
  }, [paused]);

  return (
    <div
      className="mascot-carousel"
      role="group"
      aria-roledescription="carousel"
      aria-label="The Beej squad"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="mascot-carousel-stage">
        {squad.map((mascot, index) => (
          <div key={mascot.image} className="mascot-carousel-slide" data-position={slidePosition(index, active)} aria-hidden={index !== active}>
            <Image src={`/assets/${mascot.image}`} alt={mascot.name} fill sizes="(max-width: 760px) 50vw, 260px" />
          </div>
        ))}
      </div>
      <p className="mascot-carousel-name" aria-live="off">{squad[active].name}</p>
      <div className="mascot-carousel-dots">
        {squad.map((mascot, index) => (
          <button key={mascot.image} type="button" aria-label={`Show ${mascot.name}`} aria-current={index === active} onClick={() => setActive(index)} />
        ))}
      </div>
    </div>
  );
}
