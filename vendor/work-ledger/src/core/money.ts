declare const centavosBrand: unique symbol;

/** A whole number of centavos that JavaScript holds exactly. Only `centavos` and `sum` make one. */
export type Centavos = number & { readonly [centavosBrand]: true };

export function centavos(value: number): Centavos {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${value} is not a whole number of centavos`);
  }
  return value as Centavos;
}

export function sum(values: readonly Centavos[]): Centavos {
  return values.reduce((total, value) => centavos(total + value), centavos(0));
}
