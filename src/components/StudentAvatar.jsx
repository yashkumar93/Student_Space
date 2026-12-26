import React, { useMemo } from 'react';
import { createAvatar } from '@dicebear/core';
import * as notionists from '@dicebear/notionists';

export const colors = { Lilac: 'd8c7f8', Apricot: 'ffcaac', Mint: 'b7dfcc', Sky: 'b8d7f4', Butter: 'f3df9a' };
const portraits = new Map();

function portrait(seed, color) {
  const key = seed + ':' + color;
  if (portraits.has(key)) return portraits.get(key);
  const uri = createAvatar(notionists, { seed, backgroundColor: [color] }).toDataUri();
  if (portraits.size >= 128) portraits.delete(portraits.keys().next().value);
  portraits.set(key, uri);
  return uri;
}

export function avatarColor(student) {
  return student.avatar_color || Object.values(colors)[Number(student.id) % Object.keys(colors).length] || colors.Lilac;
}

export default function StudentAvatar({ student, size }) {
  const seed = [student.id, student.avatar_variant || 0].join('-');
  const color = avatarColor(student);
  const src = useMemo(() => portrait(seed, color), [seed, color]);
  return <img className="student-portrait" src={src} width={size} height={size} alt="" />;
}
