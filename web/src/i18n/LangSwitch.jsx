import { getLang, setLang, t } from "./index.js";

const LANGS = [["en", "EN", "English"], ["vi", "VI", "Tiếng Việt"]];

export default function LangSwitch() {
  const current = getLang();
  return (
    <div className="lang-switch" role="group" aria-label={t("Language")}>
      {LANGS.map(([code, short, name]) => (
        <button key={code} type="button" lang={code} title={name} aria-label={name}
                aria-pressed={current === code} onClick={() => setLang(code)}>
          {short}
        </button>
      ))}
    </div>
  );
}
