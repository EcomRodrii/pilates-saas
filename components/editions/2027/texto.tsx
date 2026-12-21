import { Fragment } from 'react';

/** Compone un titular: lo que va entre *asteriscos* sale en la serifa cursiva. */
export function ConAcento({ texto }: { texto: string }) {
  return (
    <>
      {texto.split(/(\*[^*]+\*)/).map((trozo, i) =>
        trozo.startsWith('*') && trozo.endsWith('*')
          ? <em key={i} className="fe-serifa">{trozo.slice(1, -1)}</em>
          : <Fragment key={i}>{trozo}</Fragment>,
      )}
    </>
  );
}

export const sinAcento = (texto: string) => texto.replace(/\*/g, '');
