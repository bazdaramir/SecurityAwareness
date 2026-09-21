import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type Language = "fa" | "en";

interface LanguageContextType {
  lang: Language;
  setLang: (lang: Language) => void;
  toggleLang: () => void;
  isFa: boolean;
  t: (faText: string, enText: string) => string;
}

const LanguageContext = createContext<LanguageContextType>({
  lang: "fa",
  setLang: () => {},
  toggleLang: () => {},
  isFa: true,
  t: (faText) => faText,
});

const STORAGE_KEY = "grc_app_language";

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Language>(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === "en" || saved === "fa" ? saved : "fa";
  });

  const setLang = (newLang: Language) => {
    setLangState(newLang);
    localStorage.setItem(STORAGE_KEY, newLang);
  };

  const toggleLang = () => {
    setLang(lang === "fa" ? "en" : "fa");
  };

  const isFa = lang === "fa";

  useEffect(() => {
    document.documentElement.dir = isFa ? "rtl" : "ltr";
    document.documentElement.lang = lang;
    if (isFa) {
      document.body.classList.add("rtl");
      document.body.classList.remove("ltr");
    } else {
      document.body.classList.add("ltr");
      document.body.classList.remove("rtl");
    }
  }, [lang, isFa]);

  const t = (faText: string, enText: string) => (isFa ? faText : enText);

  return (
    <LanguageContext.Provider value={{ lang, setLang, toggleLang, isFa, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}
