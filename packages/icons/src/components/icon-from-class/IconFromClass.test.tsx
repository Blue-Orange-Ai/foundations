import {render, waitFor} from '@testing-library/react';
import {describe, expect, it} from 'vitest';
import {IconFromClass} from './IconFromClass';

const draw = (element: React.ReactElement) => render(element).container.firstElementChild;

describe('IconFromClass', () => {

	it('draws the same icon from a name and from a Remix class', async () => {
		const {container} = render(<><IconFromClass icon="add-line"/><IconFromClass icon="ri-add-line"/></>);

		await waitFor(() => expect(container.querySelectorAll('path').length).toBe(2));
		const [name, remix] = [...container.querySelectorAll('path')].map((path) => path.getAttribute('d'));
		expect(name).toBe(remix);
	});

	it('keeps the classes, so selectors written for the icon font still match', () => {
		const svg = draw(<IconFromClass icon="ri-loader-4-line spin" className="mine"/>);

		expect(svg).toHaveAttribute('data-icon', 'loader-4-line');
		expect(svg).toHaveClass('blue-orange-icon', 'ri-loader-4-line', 'spin', 'mine');
	});

	it('does not take a size helper for the icon', () => {
		expect(draw(<IconFromClass icon="ri-lg ri-robot-2-line"/>)).toHaveAttribute('data-icon', 'robot-2-line');
	});

	it('passes other props on', () => {
		expect(draw(<IconFromClass icon="ri-add-line" style={{fontSize: 20}}/>)).toHaveStyle({fontSize: '20px'});
	});

	it.each([undefined, null, '', '  '])('draws nothing for %j', (icon) => {
		expect(draw(<IconFromClass icon={icon}/>)).toBeNull();
	});

	it('leaves the classes of another icon font to that font', () => {
		const icon = draw(<IconFromClass icon="fa fa-home" className="mine"/>);

		expect(icon?.tagName).toBe('I');
		expect(icon).toHaveClass('fa', 'fa-home', 'mine');
	});
});
