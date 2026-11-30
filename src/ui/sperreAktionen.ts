import { aufhebenFrage } from '../logic/sperre/oberflaeche';
import { useSperre } from './sperreKontext';

/** Asks, then lifts the lock of somebody else (the question names holder and duration). */
export function useSperreAufheben(): () => Promise<void> {
  const { dienst, ansicht } = useSperre();
  return async () => {
    const frage = aufhebenFrage(ansicht.zustand, ansicht.jetzt, ansicht.zone);
    if (!dienst || !frage || !window.confirm(frage)) return;
    await dienst.aufheben();
  };
}
