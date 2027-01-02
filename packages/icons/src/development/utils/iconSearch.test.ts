import {describe, expect, it} from 'vitest';
import {iconCatalog} from '../../generated/iconCatalog';
import {iconNames} from '../../generated/iconNames';
import {CUSTOM, groupIcons} from './iconSearch';

const search = (query: string, rest = {}) => groupIcons(iconCatalog, {query, style: 'all', ...rest});
const names = (groups: ReturnType<typeof search>) => groups.flatMap(({icons}) => icons.map(({name}) => name));

describe('groupIcons', () => {

	it('lists every icon by category while browsing', () => {
		const groups = search('');
		expect(groups).toHaveLength(20);
		expect(groups[0].title).toBe('Arrows');
		expect(names(groups)).toHaveLength(iconNames.length);
	});

	it('puts the icon called what was typed first', () => {
		expect(names(search('home')).slice(0, 2)).toEqual(['home-fill', 'home-line']);
	});

	it('finds icons by keyword, after those found by name', () => {
		const groups = search('trash');
		expect(groups.map(({title}) => title)).toEqual(['By keyword']);
		expect(names(groups)).toContain('delete-bin-line');
	});

	it('needs every word to match', () => {
		expect(names(search('cloud off'))).toEqual(['cloud-off-fill', 'cloud-off-line']);
	});

	it('accepts names copied from the Remix Icon website', () => {
		expect(names(search('ri-home-line'))[0]).toBe('home-line');
	});

	it('filters by style, keeping icons that have only one drawing', () => {
		const lines = names(search('', {style: 'line'}));
		expect(lines).toContain('home-line');
		expect(lines).toContain('bold');
		expect(lines).not.toContain('home-fill');
	});

	it('filters by category', () => {
		expect(search('', {category: 'Weather'}).map(({title}) => title)).toEqual(['Weather']);
		expect(names(search('', {category: CUSTOM}))).toHaveLength(iconCatalog.filter(({custom}) => custom).length);
	});

	it('finds nothing for nonsense', () => {
		expect(search('zzzzqqq')).toEqual([]);
	});
});
