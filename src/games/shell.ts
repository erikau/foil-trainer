import { h } from '../engine/dom.ts';
import logo from '../brand/logo.svg';
import type { Host } from './registry.ts';

/** Menu pieces that every course has in common. */

export const starText = (n: number): HTMLElement => h('span', { class: 'stars', 'aria-label': `${n} of 3 stars` }, h('i', {}, '★'.repeat(n)), '★'.repeat(3 - n));

export const lock = (): HTMLElement => h('span', { class: 'lock', role: 'img', 'aria-label': 'Locked' });

/** The name on top, with the switch between the courses under it. */
export function brand(host: Host, id: string, title: string, line: string, rest: string): HTMLElement {
  return h('header', { class: 'brand' },
    h('img', { src: logo, alt: '', width: 96, height: 96 }),
    h('div', {}, h('h1', {}, title), h('p', {}, line, h('span', {}, rest)),
      h('div', { class: 'courses', role: 'group', 'aria-label': 'Course' }, ...host.courses.map((c) =>
        h('button', { id: `course-${c.id}`, 'aria-pressed': String(c.id === id), onclick: () => { if (c.id !== id) host.open(c.id); } }, c.name)))));
}

/** Who made this, at the end of every tab. */
export const credit = (): HTMLElement => h('p', { class: 'credit' }, 'Created by Erik Tveitnes · ',
  h('a', { id: 'linkedin', href: 'https://www.linkedin.com/in/erik-tveitnes/', target: '_blank', rel: 'noopener', 'aria-label': 'Erik Tveitnes on LinkedIn (opens in a new tab)' }, 'LinkedIn'));
