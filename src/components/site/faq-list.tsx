"use client";
import { useEffect } from "react";
import { Plus } from "lucide-react";
export function FaqList({
  items,
}: {
  items: { id: string; question: string; answer: string }[];
}) {
  useEffect(() => {
    function open() {
      try {
        const element = document.getElementById(
          decodeURIComponent(location.hash.slice(1)),
        );
        if (element instanceof HTMLDetailsElement) element.open = true;
      } catch {
        /* malformed hash */
      }
    }
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);
  return (
    <div className="faq-list">
      {items.map((item) => (
        <details id={item.id} key={item.id}>
          <summary>
            <span>{item.question}</span>
            <Plus size={19} />
          </summary>
          <p>{item.answer}</p>
        </details>
      ))}
    </div>
  );
}
