import {render, screen, waitFor} from '@testing-library/react';
import {renderToString} from 'react-dom/server';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {Icon} from './Icon';
import {iconNames, type IconName} from '../../generated/iconNames';
import {loadIcons} from '../../utils/iconLoader';

const svgOf = (container: HTMLElement) => container.querySelector('svg')!;

describe('Icon', () => {

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('holds its space while loading, then draws the icon', async () => {
		const {container} = render(<Icon icon="add-line"/>);

		expect(svgOf(container)).toHaveAttribute('width', '1em');
		expect(container.querySelector('path')).toBeNull();

		await waitFor(() => expect(container.querySelector('path'))
			.toHaveAttribute('d', 'M11 11V5H13V11H19V13H13V19H11V13H5V11H11Z'));
	});

	it('applies width, height and color', () => {
		const {container} = render(<Icon icon="add-line" width="32px" height="24px" color="#ff6600"/>);

		expect(svgOf(container)).toHaveAttribute('width', '32px');
		expect(svgOf(container)).toHaveAttribute('height', '24px');
		expect(svgOf(container)).toHaveAttribute('fill', '#ff6600');
	});

	it('stays square when only one dimension is given', () => {
		const {container, rerender} = render(<Icon icon="add-line" width="32px"/>);
		expect(svgOf(container)).toHaveAttribute('height', '32px');

		rerender(<Icon icon="add-line" height="20px"/>);
		expect(svgOf(container)).toHaveAttribute('width', '20px');
	});

	it('inherits the text colour by default', () => {
		const {container} = render(<Icon icon="add-line"/>);
		expect(svgOf(container)).toHaveAttribute('fill', 'currentColor');
	});

	it('swaps the drawing when the icon changes', async () => {
		const {container, rerender} = render(<Icon icon="add-line"/>);
		await waitFor(() => expect(container.querySelector('path')).not.toBeNull());
		const before = container.querySelector('path')!.getAttribute('d');

		rerender(<Icon icon="zoom-in-line"/>);
		await waitFor(() => expect(container.querySelector('path')).not.toBeNull());
		expect(container.querySelector('path')!.getAttribute('d')).not.toBe(before);
	});

	it('is decorative unless it is named', () => {
		const {container, rerender} = render(<Icon icon="add-line"/>);
		expect(svgOf(container)).toHaveAttribute('aria-hidden', 'true');

		rerender(<Icon icon="add-line" title="Add a page"/>);
		expect(screen.getByRole('img', {name: 'Add a page'})).toBeInTheDocument();
	});

	it('passes other svg props through', () => {
		const {container} = render(<Icon icon="add-line" className="mine" data-testid="icon"/>);
		expect(screen.getByTestId('icon')).toBe(svgOf(container));
		expect(svgOf(container)).toHaveClass('blue-orange-icon', 'mine');
	});

	it.each(['constructor', 'no-such-icon', ''])('renders nothing for the unknown icon "%s" and says so', async (name) => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const {container} = render(<Icon icon={name as IconName}/>);

		await waitFor(() => expect(error).toHaveBeenCalledWith(expect.stringContaining(`Unknown icon "${name}"`)));
		expect(error).toHaveBeenCalledTimes(1);
		expect(container.querySelector('path')).toBeNull();
	});

	it('renders on a server once its icons are loaded', async () => {
		await loadIcons(['home-line']);
		expect(renderToString(<Icon icon="home-line"/>)).toContain('<path d="M21 20');
	});

	it('carries the whole set', () => {
		expect(iconNames.length).toBeGreaterThanOrEqual(3188);
		expect(new Set(iconNames).size).toBe(iconNames.length);
	});
});
