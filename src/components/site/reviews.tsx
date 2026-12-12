"use client";
import { useState } from "react";
import { Pause, Play, Star } from "lucide-react";
import { demoReviews } from "@/lib/site-content";
export function Reviews() {
  const [paused, setPaused] = useState(false);
  return (
    <section className="reviews-section home-reviews">
      <div className="shell">
        <div className="section-heading">
          <div>
            <h2>Отзывы покупателей после поездки</h2>
            <p>Примеры отзывов для макета — не отзывы реальных покупателей.</p>
          </div>

        </div>
      </div>
      <div className={`reviews-window ${paused ? "is-paused" : ""}`}>
        <div className="reviews-track">
          {[0, 1].map((copy) => (
            <div className="reviews-copy" key={copy} aria-hidden={copy === 1}>
              {demoReviews.map((r) => (
                <article className="review-card" key={r.name}>
                  <div
                    className="review-stars"
                    aria-label="Пример оценки: 5 из 5"
                  >
                    {Array.from({ length: 5 }, (_, i) => (
                      <Star key={i} size={14} fill="currentColor" />
                    ))}
                  </div>
                  <div className="review-person">
                    <b>{r.name}</b>
                    <span>
                      {r.flag} {r.country}
                    </span>
                  </div>
                  <p>{r.text}</p>
                </article>
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="shell review-controls">          <button
            type="button"
            className="rail-toggle"
            onClick={() => setPaused((p) => !p)}
            aria-label={paused ? "Продолжить ленту" : "Приостановить ленту"}
            aria-pressed={paused}
          >
            {paused ? <Play size={17} /> : <Pause size={17} />}<span>{paused?"Продолжить прокрутку":"Приостановить прокрутку"}</span>
          </button>
      </div>
    </section>
  );
}
