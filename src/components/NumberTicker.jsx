import React from 'react';

const DIGITS = Array.from({ length: 10 }, (_, digit) => digit);

export default function NumberTicker({ value, label }) {
  const text = String(Math.max(0, Math.floor(Number(value) || 0)));
  return (
    <span className="viewer-count" aria-label={label}>
      <span className="sr-only">{label}</span>
      <span aria-hidden="true" className="viewer-count-number">
        {Array.from(text, (character, index) => {
          const digit = Number(character);
          return (
            <span className="viewer-count-slot" key={text.length - index}>
              <span className="viewer-count-space">{character}</span>
              <span
                className="viewer-count-column"
                style={{ transform: `translateY(-${digit * 1.1}em)` }}
              >
                {DIGITS.map(number => <span key={number}>{number}</span>)}
              </span>
            </span>
          );
        })}
      </span>
      <span aria-hidden="true"> active</span>
    </span>
  );
}
