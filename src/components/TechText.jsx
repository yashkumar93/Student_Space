import React, { useMemo, useState } from 'react';
import './TechText.css';

export default function TechText({ text, className = '', ...props }) {
  const [active, setActive] = useState(-1);
  const letters = useMemo(() => Array.from(text), [text]);
  return <span className={`tech-text ${className}`.trim()} {...props}>
    {letters.map((letter, index) => letter === '\n'
      ? <br key={`${letter}-${index}`} />
      : <span key={`${letter}-${index}`} className={active === index ? 'is-active' : ''}
        onPointerEnter={() => setActive(index)} onPointerLeave={() => setActive(-1)}>{letter === ' ' ? '\u00a0' : letter}</span>)}
  </span>;
}
