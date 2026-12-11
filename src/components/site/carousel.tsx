"use client";
import { Children, useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export function Carousel({ label, className = '', children }: { label: string; className?: string; children: ReactNode }) {
  const rail = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const count = Children.count(children);
  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    function update() {
      if (!el) return;
      const first = (el.children[0] as HTMLElement | undefined)?.offsetLeft ?? 0;
      const max = el.scrollWidth - el.clientWidth;
      const distances = Array.from(el.children, node => Math.abs(Math.min((node as HTMLElement).offsetLeft - first, max) - el.scrollLeft));
      setActive(distances.indexOf(Math.min(...distances)));
    }
    update();
    el.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => { el.removeEventListener('scroll', update); observer.disconnect(); };
  }, []);
  function go(index: number) {
    const el = rail.current;
    if (!el) return;
    const first = el.children[0] as HTMLElement;
    const next = el.children[index] as HTMLElement;
    if (next) el.scrollTo({ left: next.offsetLeft - first.offsetLeft, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }
  return <div className={`home-carousel ${className}`} role="region" aria-label={label} aria-roledescription="карусель">
    <div className="home-rail" ref={rail}>{children}</div>
    <div className="home-carousel-controls">
      <button type="button" aria-label={`${label}: назад`} disabled={active <= 0} onClick={() => go(active - 1)}><ChevronLeft size={20} /></button>
      <div className="home-dots">{Array.from({ length: count }, (_, i) => <button key={i} type="button" aria-label={`${label}: страница ${i + 1}`} aria-current={active === i ? 'true' : undefined} onClick={() => go(i)}><span /></button>)}</div>
      <button type="button" aria-label={`${label}: вперёд`} disabled={active >= count - 1} onClick={() => go(active + 1)}><ChevronRight size={20} /></button>
    </div>
  </div>;
}
