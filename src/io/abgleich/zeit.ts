import { jetzt } from '../../logic/zeit';

/** Device time as `JJJJ-MM-TTThh:mm:ss` (display only). */
export const zeitStempel = (d?: Date): string => jetzt(d);
