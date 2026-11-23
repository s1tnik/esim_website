"use client";
import { useState } from "react";
import { Smartphone, CheckCircle2, Info } from "lucide-react";
export function CompatibilityCheck() {
  const [answer, setAnswer] = useState<string | null>(null);
  return (
    <div className="reading-panel">
      <Smartphone size={30} />
      <h2>Проверьте в настройках</h2>
      <p>
        Откройте раздел мобильной связи. Есть ли пункт «Добавить eSIM» или
        «Добавить мобильный тариф» с установкой по QR-коду?
      </p>
      <div className="help-links">
        {[
          ["yes", "Да, есть"],
          ["no", "Не нашёл"],
          ["unsure", "Не уверен"],
        ].map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={`leto-button ${answer === value ? "" : "pale"}`}
            aria-pressed={answer === value}
            onClick={() => setAnswer(value)}
          >
            {label}
          </button>
        ))}
      </div>
      {answer && (
        <div className="compatibility-result" role="status">
          {answer === "yes" ? (
            <>
              <CheckCircle2 size={24} />
              <div>
                <b>Это хороший признак поддержки eSIM</b>
                <p>
                  Перед покупкой ещё проверьте точную модель, регион выпуска и
                  отсутствие блокировки оператором. Наличие пункта в настройках
                  не подтверждает все условия совместимости.
                </p>
              </div>
            </>
          ) : (
            <>
              <Info size={24} />
              <div>
                <b>Проверьте точную модель у производителя</b>
                <p>
                  Поддержка зависит от модели и страны выпуска. Если
                  сомневаетесь, не оплачивайте тариф до проверки устройства.
                </p>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
