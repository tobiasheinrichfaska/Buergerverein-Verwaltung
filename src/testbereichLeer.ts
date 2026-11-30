// The build without the shared test page (the public default): there is no test area build.
import type { ReactNode } from 'react';

export const testbereichStarten: ((root: HTMLElement, anwendung: ReactNode) => void) | undefined =
  undefined;
