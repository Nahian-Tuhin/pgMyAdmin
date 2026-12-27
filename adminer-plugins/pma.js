/* ---- Double-click editing, saved without reloading the page ---- */

function pmaNote(text, isError) {
	const status = qs('#ajaxstatus');
	status.replaceChildren(ce('div', {className: (isError ? 'error' : 'message'), textContent: text}));
	status.className = 'sticky';
	pmaNoteHide(status);
}

function pmaCloseButton(close) {
	const button = ce('button', {type: 'button', className: 'pma-close', textContent: '×', title: 'Close', onclick: close});
	button.setAttribute('aria-label', 'Close');
	return button;
}

let pmaNoteTimer;

/** Add the close button and hide the message after a while, not under the mouse */
function pmaNoteHide(status) {
	const hide = () => {
		clearTimeout(pmaNoteTimer);
		status.replaceChildren();
		status.className = '';
	};
	const start = () => {
		clearTimeout(pmaNoteTimer);
		pmaNoteTimer = setTimeout(hide, qs('.error', status) ? 10000 : 4000);
	};
	status.append(pmaCloseButton(hide));
	status.onmouseenter = () => clearTimeout(pmaNoteTimer);
	status.onmouseleave = () => status.firstChild && start();
	start();
}

// Adminer's own messages would stay at the top of the page
const pmaAjaxStatus = ajaxStatus;
ajaxStatus = function (html) {
	const status = pmaAjaxStatus(html);
	clearTimeout(stickyTimeout);
	clearTimeout(pmaNoteTimer);
	html && pmaNoteHide(status);
	return status;
};

/** Open a cell for editing and remember its state */
function pmaEdit(td, target) {
	const original = td.innerHTML;
	const long = td.dataset.text == '2'; // the value is loaded by AJAX
	qs('[class^=pma-bool]', td) && td.removeAttribute('data-value'); // edit true and false, not t and f
	selectClick.call(td, {metaKey: true, target}, +td.dataset.text, td.dataset.warning);
	const input = qs('input, textarea', td);
	if (input) {
		input.pma = {original, value: (long ? null : input.value), dirty: false};
		input.addEventListener('input', () => input.pma.dirty = true);
		pmaChoices(td, input);
	}
}

/** Names of the columns on the data page and whether they accept NULL or are boolean */
function pmaColumns(page) {
	const list = qs('#pma-columns', page);
	return (list ? JSON.parse(list.dataset.columns) : []);
}

/** Buttons saving true, false or NULL to the edited cell */
function pmaChoices(td, input) {
	const isNull = /^<i>NULL<\/i>$/.test(input.pma.original);
	const name = (/\[([^\[\]]*)\]$/.exec(td.id) || ['', ''])[1].replace(/:([1-5])/g, (_, n) => ':][\"='[n - 1]);
	const column = (td.pmaColumns || pmaColumns(document)).find(column => column.name === name) || {};
	const box = ce('span', {className: 'pma-choices'});
	box.onclick = event => event.stopPropagation(); // don't select the row
	const choice = (text, save) => {
		const button = ce('button', {type: 'button', textContent: text, title: 'Save ' + text});
		button.onmousedown = event => event.preventDefault(); // leaving the field would save it
		button.onclick = save;
		box.append(button);
	};
	if (column.bool) {
		for (const text of ['true', 'false']) {
			choice(text, () => {
				input.value = text;
				input.pma.dirty = true;
				pmaSave(td, input);
			});
		}
	}
	if (column.null && !isNull) {
		choice('NULL', () => pmaSave(td, input, true));
	}
	box.firstChild && td.append(box);
}

function pmaClose(td, input) {
	input.pma.done = true;
	td.innerHTML = input.pma.original;
}

/** Save one cell */
async function pmaSave(td, input, toNull) {
	const state = input.pma;
	if (state.done || state.saving) {
		return;
	}
	// an untouched NULL cell must not be saved as an empty string
	if (!toNull && (!state.dirty || input.value === state.value)) {
		pmaClose(td, input);
		return;
	}
	state.saving = true;
	input.readOnly = true;
	try {
		const url = td.pmaUrl || location.href.replace(/#.*/, '');
		const response = await fetch(url, {
			method: 'POST',
			body: new URLSearchParams([['token', td.closest('form')['token'].value], [td.id, (toNull ? '' : input.value)], ...(toNull ? [['pma_null', '1']] : [])]),
		});
		const page = new DOMParser().parseFromString(await response.text(), 'text/html');
		const error = qs('#content .error', page);
		if (error) { // keep only the message, not the links and the script printed with it
			qsa('script, a, pre, .time, .hidden', error).forEach(el => el.remove());
			qsa('br', error).forEach(el => el.replaceWith('\n'));
		}
		if (error || !qs('#content .message', page)) {
			throw new Error(error ? error.textContent.trim() : 'Not saved. You may be logged out, reload the page.');
		}
		state.done = true;
		const saved = page.getElementById(td.id);
		const same = [...td.closest('table').querySelectorAll('td')].filter(cell => cell.id == td.id).length > 1; // identical rows without a primary key, only one was changed
		if (saved && !same) {
			saved.pmaUrl = td.pmaUrl;
			saved.pmaColumns = td.pmaColumns;
			td.replaceWith(document.adoptNode(saved));
			pmaNote('Saved.');
		} else if (td.pmaUrl) { // the result of an SQL command can't be reloaded without running it again
			td.textContent = (toNull ? 'NULL' : input.value);
			td.removeAttribute('id');
			pmaNote('Saved. Run the query again to see the current rows.');
		} else { // the primary key was changed, the row doesn't match the filter any more, it has a duplicate or it was added by Load more data
			location.reload();
		}
	} catch (error) {
		pmaNote(error.message, true);
		if (!toNull) {
			state.failed = input.value;
			input.setAttribute('aria-invalid', 'true');
		}
		input.focus();
	}
	state.saving = false;
	input.readOnly = false;
}

/** Table read by a simple query, null if a column of the result could have another name than in the table */
function pmaSqlTable(form) {
	const name = '(?:"(?:[^"]|"")+"|[a-z_\\u0080-\\uffff][\\w$\\u0080-\\uffff]*)';
	const query = qs('input[name=query]', form).value.replace(/^(\s*--[^\n]*\n)+/, '');
	const match = new RegExp('^\\s*SELECT\\s+(?:\\*|' + name + '(?:\\s*,\\s*' + name + ')*)\\s+FROM\\s+(' + name + ')\\s*(?:;?\\s*$|(?:WHERE|ORDER|LIMIT|OFFSET)\\b)', 'i').exec(query);
	const all = qs('textarea[name=query]');
	if (!match || (all && /search_path/i.test(all.value))) {
		return null;
	}
	return (match[1][0] == '"' ? match[1].slice(1, -1).replace(/""/g, '"') : match[1].toLowerCase());
}

/** URL of the data page with the only row, null if the row can't be identified */
function pmaSqlRow(tr, table) {
	for (const link of qsa('a[href*="edit="]', tr)) {
		const from = new URL(link.href).searchParams;
		if (from.get('edit') === table) {
			const to = new URLSearchParams();
			let i = 0;
			for (const [key, value] of from) {
				const match = /^where\[(.*)\]$/.exec(key);
				if (match) {
					const col = match[1].replace(/:([1-5])/g, (_, n) => ':][\"='[n - 1]);
					to.append('where[' + i + '][col]', col);
					to.append('where[' + i + '][op]', '=');
					to.append('where[' + i++ + '][val]', value);
				} else if (key != 'edit') {
					to.append(key, value);
				}
			}
			to.append('select', table);
			to.append('text_length', ''); // whole texts
			return (i ? location.pathname + '?' + to : null);
		}
	}
	return null;
}

/** Edit a cell in the result of an SQL command, it is loaded from the data page and saved there */
async function pmaSqlEdit(td) {
	const form = td.closest('form');
	const table = pmaSqlTable(form);
	const url = table !== null && pmaSqlRow(td.parentNode, table);
	if (!url) {
		pmaNote('Only the result of a simple SELECT from one table with its primary key can be edited.', true);
		return;
	}
	const column = qsa('thead th', td.closest('table'))[td.cellIndex].textContent;
	const id = '][' + column.replace(/[:\]\["=]/g, char => ':' + (':][\"='.indexOf(char) + 1)) + ']';
	try {
		const page = new DOMParser().parseFromString(await (await fetch(url)).text(), 'text/html');
		const cells = [...qsa('#table td[data-text]', page)].filter(cell => cell.id.endsWith(id));
		if (cells.length != 1) {
			throw new Error('This cell cannot be edited. The row may have changed, run the query again.');
		}
		const cell = document.adoptNode(cells[0]);
		cell.pmaColumns = pmaColumns(page);
		cell.pmaUrl = url;
		td.replaceWith(cell);
		pmaEdit(cell, cell);
		form['save'] && (form['save'].disabled = true); // the cell is saved by Enter
	} catch (error) {
		pmaNote(error.message, true);
	}
}

let pmaRow; // checkbox of the row and its state before the double click

document.addEventListener('mousedown', event => {
	if (event.detail == 1) {
		const row = event.target.closest('tr');
		const box = row && qs('input[name="check[]"]', row);
		pmaRow = (box ? {box, checked: box.checked} : null);
	}
});

document.addEventListener('dblclick', event => {
	const td = event.target.closest('td[data-text]');
	const result = !td && event.target.closest('#content form .scrollable td');
	if (result && !event.target.closest('input, textarea, a') && qs('input[name=query]', result.closest('form'))) {
		pmaSqlEdit(result);
	}
	if (!td || event.target.closest('input, textarea, a')) {
		return;
	}
	if (pmaRow && pmaRow.box.closest('tr') == td.parentNode && pmaRow.box.checked != pmaRow.checked) {
		pmaRow.box.checked = pmaRow.checked;
		trCheck(pmaRow.box);
	}
	pmaEdit(td, event.target);
});

// Enter saves, Shift+Enter adds a new line, Esc cancels
document.addEventListener('keydown', event => {
	const choices = event.target.closest('.pma-choices');
	const input = (choices ? qs('input, textarea', choices.parentNode) : event.target);
	if (!input.pma || event.isComposing || (choices && event.key == 'Enter')) {
		return;
	}
	const td = input.closest('td');
	if (event.key == 'Escape') {
		event.stopPropagation();
		pmaClose(td, input);
	} else if (event.key == 'Enter' && !event.shiftKey) {
		event.preventDefault();
		event.stopPropagation();
		if (td.id) {
			pmaSave(td, input);
		} else { // the result of an SQL command has its own Save
			input.form['save'].click();
		}
	}
}, true);

// leaving the cell saves it, switching to another window doesn't
document.addEventListener('focusout', event => {
	const choices = event.target.closest('.pma-choices');
	const input = (choices ? qs('input, textarea', choices.parentNode) : event.target);
	if (input && input.pma && input.parentNode.contains(event.relatedTarget)) { // to the buttons
		return;
	}
	if (input && input.pma && input.pma.failed === input.value) { // the same error again, Enter retries
		return;
	}
	if (input && input.pma && document.activeElement !== input && input.isConnected && input.closest('td').id) {
		pmaSave(input.closest('td'), input);
	}
});

/* ---- Row and table actions, all of them press Adminer's own buttons ---- */

const pmaBoxes = 'input[name="check[]"], input[name="tables[]"], input[name="views[]"], input[name="db[]"]';

// name what is going to be deleted instead of "Are you sure?"
confirmClick = function (message) {
	const button = this;
	const form = button.form;
	if (!form || !/^(drop|truncate|delete)$/.test(button.name)) {
		return confirm(message);
	}
	const checked = [...qsa(pmaBoxes, form)].filter(box => box.checked && !(button.name == 'truncate' && box.name == 'views[]'));
	const verb = {drop: 'DROP', truncate: 'EMPTY', 'delete': 'DELETE'}[button.name];
	if (form['all'] && form['all'].checked) {
		return confirm(verb + ' the WHOLE RESULT, not only the ticked rows?\n\nThis cannot be undone.');
	}
	if (!checked.length) {
		return confirm(message);
	}
	const what = (checked[0].name == 'check[]'
		? checked.length + ' row(s)'
		: checked.length + ' ' + (checked[0].name == 'db[]' ? 'database(s)' : 'table(s)') + ':\n' + checked.map(box => box.value).join('\n')
	);
	return confirm(verb + ' ' + what + '\n\nThis cannot be undone.');
};

/** Run Adminer's button for one item only */
function pmaAction(box, name) {
	const form = box.form;
	for (const other of qsa(pmaBoxes, form)) {
		if (other.checked != (other == box)) {
			other.checked = (other == box);
			trCheck(other);
		}
	}
	// "Whole result" would apply the action to every row
	for (const all of qsa('#all-page, #check-all, input[name="all"]', form)) {
		all.checked = false;
	}
	trCheck(box); // enables the buttons
	form[name].click();
}

function pmaIcon(name, label) {
	const img = ce('img', {src: 'pma-img/' + name + '.png', alt: ''});
	return [img, ' ' + label];
}

function pmaButton(box, name, icon, label) {
	// type=button: a submit button here would be triggered by Enter
	const button = ce('button', {type: 'button', className: 'link pma-action pma-' + name});
	button.append(...pmaIcon(icon, label));
	button.addEventListener('click', event => {
		event.stopPropagation(); // don't toggle the row
		pmaAction(box, name);
	});
	return button;
}

function pmaRowButtons(table) {
	for (const edit of qsa('tbody td.check > a.edit', table)) {
		const cell = edit.parentNode;
		const box = qs('input[name="check[]"]', cell);
		if (!box || !box.form['delete'] || !box.form['clone'] || qs('.pma-action', cell)) {
			continue;
		}
		cell.prepend(box); // the checkbox is first in phpMyAdmin
		edit.replaceChildren(...pmaIcon('b_edit', 'Edit'));
		edit.after(' ', pmaButton(box, 'clone', 'b_insrow', 'Copy'), ' ', pmaButton(box, 'delete', 'b_drop', 'Delete'));
	}
}

/** Browse, Structure, Search, Insert, Empty and Drop next to every table */
function pmaTableButtons(table) {
	const head = qs('thead tr', table);
	const title = ce('th', {textContent: 'Action'});
	head.children[1].after(title);
	for (const row of qsa('tbody tr', table)) {
		const cell = ce('td', {className: 'pma-actions'});
		row.children[1].after(cell);
		const box = qs(pmaBoxes, row);
		const link = qs('th a', row);
		if (!box || !link) { // total
			continue;
		}
		const view = (box.name == 'views[]');
		const url = key => link.getAttribute('href').replace(/([?&])table=/, '$1' + key + '=');
		const add = (icon, label, href) => {
			const a = ce('a', {href});
			a.append(...pmaIcon(icon, label));
			cell.append(a, ' ');
		};
		add('b_browse', 'Browse', url('select'));
		add('b_props', 'Structure', url('table'));
		add('b_search', 'Search', url('select') + '#fieldset-search');
		if (!view) {
			add('b_insrow', 'Insert', url('edit'));
			cell.append(pmaButton(box, 'truncate', 'b_empty', 'Empty'), ' ');
		}
		cell.append(pmaButton(box, 'drop', 'b_drop', 'Drop'));
		link.href = url('select'); // the name opens the data
	}
}

/** Untick everything in the rows hidden by the filter so that no action can touch them */
function pmaUntickHidden(form) {
	for (const box of qsa(pmaBoxes, form)) {
		if (box.checked && box.closest('tr').hidden) {
			box.checked = false;
			trCheck(box);
		}
	}
}

// "Check all" ticks only the visible rows
const pmaFormCheck = formCheck;
formCheck = function (name) {
	pmaFormCheck.call(this, name);
	pmaUntickHidden(this.form);
};

/** Filter the list of tables by name */
function pmaTableFilter(table) {
	const rows = [...qsa('tbody tr', table)].filter(row => qs(pmaBoxes, row));
	const input = ce('input', {type: 'search', id: 'pma-filter', placeholder: 'Filter tables by name', autocomplete: 'off'});
	input.setAttribute('aria-label', input.placeholder);
	const count = ce('span', {className: 'pma-count'});
	count.setAttribute('role', 'status');
	const bar = ce('div', {className: 'pma-filter'});
	bar.append(input, ' ', count);
	const search = qs('input[name=query]', table.closest('form'));
	(search ? search.closest('fieldset') : table.closest('.scrollable')).before(bar);
	const key = 'pma-filter ' + location.search;
	const apply = () => {
		const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
		let shown = 0;
		for (const row of rows) {
			const name = qs(pmaBoxes, row).value.toLowerCase();
			row.hidden = !words.every(word => name.includes(word));
			shown += !row.hidden;
		}
		pmaUntickHidden(table.closest('form'));
		count.textContent = (words.length ? shown + ' of ' + rows.length : rows.length) + ' tables';
		sessionStorage.setItem(key, input.value);
	};
	input.addEventListener('input', apply);
	input.addEventListener('keydown', event => {
		if (event.key == 'Enter') { // don't send the form, open the only match
			event.preventDefault();
			event.stopPropagation();
			const match = rows.filter(row => !row.hidden);
			if (match.length == 1) {
				location.href = qs('th a', match[0]).href;
			}
		}
	});
	input.value = sessionStorage.getItem(key) || ''; // stays after Empty or Drop
	apply();
	if (rows.every(row => row.hidden)) { // all matching tables were dropped
		input.value = '';
		apply();
	}
}

/** "Check all" and "With selected" under the list */
function pmaCheckAll(form, pattern) {
	const count = qs('#selected', form);
	if (!count) {
		return;
	}
	const legend = count.parentNode;
	const box = ce('input', {type: 'checkbox', id: 'pma-check-all'});
	const label = ce('label', {className: 'pma-check-all'});
	const arrow = ce('img', {src: 'pma-img/arrow_ltr.png', alt: ''});
	label.append(arrow, ' ', box, ' Check all');
	box.addEventListener('change', () => formCheck.call(box, pattern));
	legend.replaceChildren('With selected: ', count);
	legend.parentNode.before(label);
	form.addEventListener('click', () => setTimeout(() => {
		pmaUntickHidden(form); // Shift+click ticks also the hidden rows in between
		const boxes = [...qsa(pmaBoxes, form)].filter(el => !el.closest('tr').hidden);
		box.checked = boxes.length > 0 && boxes.every(el => el.checked);
	}));
}

/* ---- Page setup ---- */

/** An unused search looks for a part of the text in any letter case, like MySQL does */
function pmaSearchDefaults() {
	for (const input of qsa('#fieldset-search input[name$="[val]"], input[name=query]')) {
		const op = qs('select[name$="[op]"], select[name=op]', input.parentNode);
		if (!input.pmaReady && !input.value && op && [...op.options].some(option => option.value == 'ILIKE %%')) {
			op.value = 'ILIKE %%';
		}
		for (const option of (op ? op.options : [])) {
			if (option.value == 'ILIKE %%' && option.text != 'contains') {
				option.setAttribute('value', option.value); // keep the value sent to the server, only the label changes
				option.text = 'contains';
			}
		}
		input.pmaReady = true; // don't overwrite the operator chosen by the user
		input.placeholder = 'Text to search';
	}
}

function pmaOpenHash() {
	const el = /^#(import|fieldset-search)$/.test(location.hash) && qs(location.hash);
	if (el) {
		alterClass(el, 'hidden', false);
		el.scrollIntoView({block: 'nearest'});
		const input = qs('input:not([type=hidden])', el);
		input && input.focus();
	}
}

addEventListener('hashchange', pmaOpenHash);

/** Search bar above the data and action bar below it */
function pmaDataPage() {
	const form = qs('#form');
	const search = form && qs('#fieldset-search', form);
	if (!search) {
		return;
	}
	form.classList.add('pma-data');
	const params = new URLSearchParams(location.search);
	const used = name => [...params.keys()].some(key => key.startsWith(name));
	const box = selector => {
		const el = qs(selector, form);
		return el && el.closest('fieldset');
	};
	const mark = (selector, name) => {
		const el = box(selector);
		el && el.classList.add('pma-' + name);
	};
	mark('#fieldset-search', 'search');
	mark('#fieldset-sort', 'sort');
	mark('#fieldset-select', 'columns');
	mark('input[name=limit]', 'limit');
	mark('input[name=text_length]', 'length');
	mark('#noindex', 'go');
	alterClass(search, 'hidden', false);
	alterClass(document.documentElement, 'pma-modify', params.has('modify')); // cells are saved one by one, the Save button is only for editing all of them
	const sort = qs('#fieldset-sort', form);
	sort && alterClass(sort, 'hidden', !used('order[')); // open only if the user sorts, not for the default primary key
	const label = (id, text) => {
		const link = qs('#legend-' + id + ' a', form) || qs('#legend-' + id, form);
		link && (link.textContent = text);
	};
	label('select', 'Columns');
	label('limit', 'Rows');
	if (used('where[') || used('order[') || used('columns[')) {
		const reset = ce('a', {className: 'pma-reset', textContent: 'Reset', href: location.pathname + location.search.replace(/&(where|order|desc|columns|page)(\[|=)[^&]*/g, '')});
		qs('#noindex', form).after(reset);
	}
	const title = qs('#title');
	if (title) {
		title.replaceChildren(ce('img', {src: 'pma-img/b_browse.png', alt: ''}), ' ' + params.get('select'));
	}
	const code = qs('#content > p > code.sql');
	code && code.parentNode.classList.add('pma-query');

	const table = qs('#table');
	const head = table && qs('thead td', table);
	if (head) {
		head.classList.add('pma-head');
		head.append(' Actions');
	}
	const footer = qs('.footer > div');
	if (!footer) {
		return;
	}
	footer.classList.add('pma-bar');
	const footerMark = (selector, name) => {
		const el = qs(selector, footer);
		el && el.closest('fieldset').classList.add('pma-' + name);
	};
	footerMark('input[name=all]', 'whole');
	footerMark('#save', 'save');
	footerMark('input[name=delete]', 'selected');
	footerMark('#fieldset-export', 'export');
	const pages = [...qsa('fieldset', footer)].find(el => qs('a[href*="page="]', el));
	pages && pages.classList.add('pma-pages');
	const whole = qs('.pma-whole', footer);
	if (whole && !pages) { // everything is on this page so it would be the same as Check all, show only the number of rows
		whole.classList.add('pma-count-only');
	}
	const update = qs('a[href="#import"]');
	update && (update.textContent = 'Import CSV and update the rows with the same key');
	const clone = qs('input[name=clone]', footer);
	clone && (clone.value = 'Copy');
}

/** The table name opens the data like in phpMyAdmin, the icon opens the structure */
function pmaTableLinks(list) {
	for (const li of (list ? qsa('li', list) : [])) {
		const [first, name] = qsa('a', li);
		if (first && name) {
			[first.href, name.href] = [name.href, first.href];
			[first.title, name.title] = [name.title, first.title];
			first.replaceChildren(ce('img', {src: 'pma-img/' + (name.matches('.view') ? 'b_views' : 'b_props') + '.png', alt: first.title}));
		}
	}
}

/** Arrows in the sidebar: hide the tables of the current database, show the tables of another one without leaving the page */
function pmaSidebar() {
	for (const button of qsa('.pma-toggle')) {
		const li = button.closest('li');
		const link = qs('a', li);
		const set = open => button.setAttribute('aria-expanded', open);
		if (li.matches('.current')) {
			const key = 'pma-closed ' + link.href;
			const show = open => {
				set(open);
				alterClass(qs('#menu'), 'pma-closed', !open);
			};
			show(!localStorage.getItem(key));
			button.onclick = () => {
				const open = button.getAttribute('aria-expanded') != 'true';
				open ? localStorage.removeItem(key) : localStorage.setItem(key, 1);
				show(open);
			};
			continue;
		}
		let list;
		button.onclick = async () => {
			const open = button.getAttribute('aria-expanded') != 'true';
			set(open);
			if (list) {
				list.hidden = !open;
				return;
			}
			list = ce('ul', {className: 'pma-tables', textContent: 'Loading…'});
			li.append(list);
			try {
				const response = await fetch(link.href);
				const tables = qs('#tables', new DOMParser().parseFromString(await response.text(), 'text/html'));
				if (!response.ok) {
					throw new Error(response.statusText);
				}
				list.replaceChildren(...(tables ? tables.children : []));
				list.children.length || (list.textContent = 'No tables');
				pmaTableLinks(list);
			} catch (e) {
				list.remove();
				list = null;
				set(false);
				pmaNote('Cannot load the tables.', true);
			}
		};
	}
}

/** Clear names of the export options, download by default */
function pmaExportLabels() {
	const labels = {text: 'View as text', file: 'Save as file', gz: 'Compressed file (gzip)', csv: 'CSV', 'csv;': 'CSV (;)'};
	for (const input of qsa('#content :is(input[name=output], input[name=format])')) {
		if (labels[input.value] && input.nextSibling) {
			input.nextSibling.textContent = labels[input.value];
		}
	}
	for (const select of qsa('#content :is(select[name=output], select[name=format])')) {
		for (const option of select.options) {
			option.text = labels[option.value] || option.text;
		}
		if (select.name == 'output' && !/(^|; )adminer_import=[^;]*output/.test(document.cookie)) {
			select.value = 'file';
		}
	}
}

/** Export: Quick downloads everything as one file, Custom shows all the options */
function pmaExport() {
	const table = qs('#content input[name=output]');
	const params = new URLSearchParams(location.search);
	if (!table || !params.has('dump')) {
		return;
	}
	const form = table.form;
	const single = params.get('dump') != '' && !params.get('dump').endsWith('%');
	const defaults = () => {
		const schemas = !params.get('db') || params.get('ns') === '';
		const values = {output: 'file', db_style: (params.get('db') ? '' : 'CREATE'), schema_style: (schemas ? 'CREATE' : ''), table_style: 'CREATE', data_style: 'INSERT'};
		for (const name in values) {
			form[name] && (form[name].value = values[name]);
		}
		// auto_increment continues the numbering of the new rows after the import
		for (const [name, checked] of [['auto_increment', true], ['triggers', true], ['types', !single], ['routines', !single]]) {
			form[name] && (form[name].checked = checked);
		}
	};
	if (!/(^|; )adminer_export=/.test(document.cookie)) {
		defaults();
	}
	form.format.value = 'sql';
	const method = ce('div', {id: 'pma-method'});
	const radio = (value, text) => {
		const label = ce('label');
		const input = ce('input', {type: 'radio', name: 'pma_method', value: value, checked: value == 'quick'});
		input.onchange = () => alterClass(form, 'pma-quick', value == 'quick');
		label.append(input, ' ' + text);
		method.append(label);
	};
	radio('quick', 'Quick: ' + (single ? 'the whole table' : (params.get('ns') ? 'everything in the schema ' + params.get('ns') : (params.get('db') ? 'the whole database' : 'all databases except postgres and template1'))) + ' in one file');
	radio('custom', 'Custom: choose the tables and all the options');
	const schemas = params.get('ns') && !single ? [...qsa('#pma-schema select[name=ns] > option')].filter(option => option.value != '') : [];
	if (schemas.length > 1) {
		const all = new URLSearchParams(params);
		all.set('ns', '');
		const note = ce('p', {className: 'pma-hint', textContent: 'This database has ' + schemas.length + ' schemas. '});
		note.append(ce('a', {href: location.pathname + '?' + all, textContent: 'Export all of them'}));
		method.append(note);
	}
	form.prepend(method);
	form.classList.add('pma-quick', 'pma-export-form');
	form.addEventListener('submit', () => {
		if (form.pma_method.value == 'quick') {
			defaults();
			if (!single) {
				qsa('input[name="tables[]"], input[name="data[]"], input[name="databases[]"], input[name="schemas[]"]', form).forEach(input => input.checked = (input.name != 'databases[]' || !/^(postgres|template\d+)$/.test(input.value))); // these exist on every server
			}
		}
	});
	const button = qs('.pma-primary', form);
	form.append(button.closest('p')); // below the list of tables
	qs('#title').lastChild.textContent = 'Export ' + (single ? 'table: ' + params.get('dump') : (params.get('db') ? 'database: ' + params.get('db') : 'databases'));
}

/** Import: one drop area for all formats, the chosen files are checked before the upload */
function pmaImport() {
	const box = qs('#pma-import');
	const file = qs('#sql-file');
	if (!box || !file) {
		return;
	}
	const form = file.form;
	const params = new URLSearchParams(location.search);
	const table = params.get('pma_table');
	const max = +box.dataset.max;
	const tables = [...qsa('#tables li')].map(li => li.textContent.trim());
	const size = bytes => (bytes < 1024 ? bytes + ' B' : (bytes < 1048576 ? (bytes / 1024).toFixed(1) + ' KB' : +(bytes / 1048576).toFixed(1) + ' MB'));
	const kind = name => (/\.(csv|tsv|txt|tar)(\.gz)?$/i.test(name) ? 'csv' : (/\.(p?g?sql)(\.gz)?$/i.test(name) ? 'sql' : (/\.gz$/i.test(name) ? '' : 'other')));
	const csv = qs('input[name="csv_file[]"]', form);
	csv && csv.closest('fieldset').remove(); // the same is done by our field

	const first = file.closest('fieldset');
	qs('legend', first).textContent = 'File to import';
	const label = qs('label[for=sql-file]', first);
	label.nextSibling.remove(); // colon
	const progress = qs('progress', form);
	const zone = ce('div', {className: 'pma-dropzone'});
	const list = ce('ul', {className: 'pma-files'});
	const problem = ce('p', {className: 'pma-problem'});
	problem.setAttribute('role', 'alert');
	file.before(zone);
	label.replaceChildren(ce('img', {src: 'pma-img/b_import.png', alt: ''}), ce('span', {innerHTML: '<b>Choose a file</b> or drop it here'}), ce('small', {textContent: '.sql or .csv, also compressed (.gz). Up to ' + size(max) + '.'}));
	zone.append(file, label);
	zone.after(list, problem);
	file.accept = '.sql,.psql,.pgsql,.gz,.csv,.tsv,.txt,.tar';

	const target = name => {
		if (form.pma_format.value != 'csv') {
			return '';
		}
		if (table) {
			return 'adds rows to ' + table;
		}
		if (/\.tar(\.gz)?$/i.test(name)) {
			return 'one table for each file inside';
		}
		const to = name.replace(/\.(csv|tsv|txt)?(\.gz)?$/i, '');
		return (tables.includes(to) ? 'adds rows to ' : 'creates the table ') + to;
	};
	const button = qs('.pma-primary', form);
	const setFiles = files => {
		const data = new DataTransfer();
		files.forEach(item => data.items.add(item));
		file.files = data.files;
	};
	const show = () => {
		const files = [...file.files];
		const format = form.pma_format.value;
		alterClass(form, 'pma-is-csv', format == 'csv');
		form.error_stops.closest('label').hidden = !!(form.pma_atomic && form.pma_atomic.checked && format == 'sql'); // it always stops
		list.replaceChildren(...files.map((item, i) => {
			const li = ce('li');
			const remove = ce('button', {type: 'button', className: 'pma-remove', textContent: '×', title: 'Remove ' + item.name});
			remove.setAttribute('aria-label', remove.title);
			remove.onclick = () => {
				setFiles(files.filter((_, j) => j != i));
				detect();
				file.focus();
			};
			li.append(ce('b', {textContent: item.name}), ce('span', {textContent: size(item.size)}), ce('em', {textContent: target(item.name)}), remove);
			alterClass(li, 'pma-bad', item.size > max || kind(item.name) == 'other');
			return li;
		}));
		const other = files.find(item => kind(item.name) == 'other');
		const kinds = new Set(files.map(item => kind(item.name)).filter(Boolean));
		problem.textContent = (other ? other.name + ' is not an SQL or CSV file.'
			: kinds.size > 1 ? 'Import SQL and CSV files separately.'
			: files.length > +box.dataset.files ? 'Import at most ' + box.dataset.files + ' files at once.'
			: files.reduce((sum, item) => sum + item.size, 0) > max ? 'Too big, this server accepts up to ' + size(max) + '. Compress the file to .gz or raise upload_max_filesize and post_max_size in php.ini.'
			: files.length && format == 'csv' && !params.get('db') ? 'Open a database first to import a CSV file.'
			: '');
		button.disabled = !files.length || !!problem.textContent;
	};
	const detect = () => {
		const found = [...file.files].map(item => kind(item.name)).find(name => name == 'csv' || name == 'sql');
		if (found) {
			form.pma_format.value = found;
		}
		show();
	};
	form.pma_format.forEach(input => input.onchange = show);
	form.pma_atomic && (form.pma_atomic.onchange = show);
	file.addEventListener('change', event => {
		event.stopImmediatePropagation(); // our message replaces the alert of Adminer
		detect();
	}, true);

	// a file dropped next to the area would be opened by the browser instead of the page
	let depth = 0;
	const hasFiles = event => event.dataTransfer && [...event.dataTransfer.types].includes('Files');
	const drag = change => event => {
		if (hasFiles(event)) {
			depth += change;
			alterClass(zone, 'pma-over', depth > 0);
		}
	};
	document.addEventListener('dragenter', drag(1));
	document.addEventListener('dragleave', drag(-1));
	document.addEventListener('dragover', event => hasFiles(event) && event.preventDefault());
	document.addEventListener('drop', event => {
		if (hasFiles(event)) {
			event.preventDefault();
			depth = 0;
			alterClass(zone, 'pma-over', false);
			setFiles([...event.dataTransfer.files]);
			detect();
		}
	});

	qs('.pma-csv', box).after(ce('span', {className: 'pma-csv pma-hint', textContent: 'The separator (comma, semicolon or tab) is detected.'}));
	const options = ce('fieldset');
	const optionsBox = ce('div');
	options.append(ce('legend', {textContent: 'Options'}), optionsBox);
	for (const [name, text] of [['error_stops', 'Stop at the first error'], ['only_errors', 'Show only errors, not every query']]) {
		const option = form[name].closest('label');
		option.lastChild.textContent = ' ' + text;
		optionsBox.append(option);
		alterClass(option, 'pma-only-sql', name == 'only_errors');
	}
	box.after(options);
	const atomic = form.pma_atomic;
	if (atomic) {
		optionsBox.prepend(atomic.closest('label'));
	}
	const undone = [...qsa('#content > pre')].find(pre => pre.textContent.startsWith('ROLLBACK -- Adminer'));
	const error = qs('#content > .error');
	if (undone && error) {
		const done = undone.nextElementSibling;
		done && done.matches('.message') && done.remove(); // the number of the queries which were undone
		undone.replaceWith(ce('p', {className: 'error', textContent: 'Nothing was imported, the changes made before the error were undone.'}));
	}

	form.append(ce('p', {className: 'pma-submit'}));
	form.lastChild.append(button, ...(progress ? [progress] : []));
	const setBusy = busy => {
		button.value = (busy ? 'Importing…' : 'Import');
		alterClass(form, 'pma-busy', busy);
	};
	setBusy(false);
	form.addEventListener('submit', event => {
		form.matches('.pma-busy') ? event.preventDefault() : setBusy(true); // a second click would import twice
	});
	window.addEventListener('pageshow', () => { // also after Back, the browser can restore the files
		setBusy(false);
		show();
	});
	show();
	qs('#title').lastChild.textContent = 'Import into ' + (table ? 'table: ' + table : (params.get('db') ? 'database: ' + params.get('db') : 'the server'));
}

/** Forms, titles and buttons of all the other pages */
function pmaOtherPages() {
	const params = new URLSearchParams(location.search);
	const title = qs('#title');
	const tab = qs('#pma-tabs a.active img');
	if (title && tab && !qs('img', title)) {
		title.prepend(tab.cloneNode(), ' ');
	}
	for (const form of qsa('#content > form')) {
		if (form.matches('#jump-form, .pma-data') || qs('.checkable, .footer', form)) {
			continue; // lists have their own action bar
		}
		if (params.has('sql') && form.id != 'form') {
			continue; // result of a query
		}
		if (!qs('#username', form)) {
			form.classList.add('pma-card');
		}
		alterClass(form, 'pma-sql', !!qs('textarea[name=query]', form));
		const buttons = [...qsa('input[type=submit]', form)].filter(button => !button.name);
		buttons.length && buttons[buttons.length - 1].classList.add('pma-primary');
	}
	const kill = params.has('processlist') && qs('#content > form:not(#jump-form) input[type=submit]');
	kill && kill.classList.add('pma-danger');
	const alter = params.has('table') && qs('#pma-tabs a[href*="&create="]');
	const columns = alter && qs('#content > .scrollable');
	if (columns) {
		const links = ce('p', {className: 'links'});
		links.append(ce('a', {href: alter.href, textContent: 'Change columns'}));
		columns.after(links);
	}
}

/* ---- Saved servers: kept only in this browser, never with a password ---- */

function pmaServers() {
	try {
		const servers = JSON.parse(localStorage.getItem('pma-servers'));
		return (Array.isArray(servers) ? servers : []);
	} catch (e) {
		return [];
	}
}

/** Tell PHP which servers require SSL */
function pmaServersSsl() {
	const ssl = [...new Set(pmaServers().filter(server => server.ssl).map(server => server.host.toLowerCase()))];
	document.cookie = 'pma_ssl=' + encodeURIComponent(JSON.stringify(ssl)) + '; path=' + location.pathname + '; max-age=' + (ssl.length ? 31536000 : 0) + '; SameSite=Strict';
}

/** Opens the server directly if you are logged in to it, otherwise the login form with everything but the password */
function pmaServerUrl(server) {
	const params = new URLSearchParams({pgsql: server.host, username: server.user});
	server.db && params.set('db', server.db);
	return location.pathname + '?' + params;
}

const pmaColors = ['red', 'orange', 'green', 'blue', 'purple'];

/** Class with the color of a saved server */
function pmaServerColor(server) {
	return (server && pmaColors.includes(server.color) ? 'pma-' + server.color : '');
}

/** A password must not travel over the internet unencrypted */
function pmaServerRemote(host) {
	return !/^\s*(localhost|127\.|\[?::1|$)/i.test(host);
}

/** Saved server which is open now */
function pmaServerActive() {
	const params = new URLSearchParams(location.search);
	const host = params.get('pgsql') || 'localhost';
	const normal = (pmaServerHost(host, '') || host).toLowerCase();
	const current = pmaServers().map((server, i) => ({...server, i})).filter(server => server.host.toLowerCase() == normal && server.user == params.get('username'));
	return (current.find(server => server.db == params.get('db')) || current[0] || {i: -1}).i;
}

/** Host with a port, empty if it is not valid */
function pmaServerHost(host, port) {
	host = host.trim();
	const match = /^(.*[^:]):(\d+)$/.exec(host); // host:port pasted to one field
	if (match && (!match[1].includes(':') || match[1].endsWith(']'))) {
		[, host, port] = match;
	}
	if (/^[\da-f:]*:[\da-f:.]*$/i.test(host)) {
		host = '[' + host + ']'; // IPv6
	}
	port = +(port || 5432);
	return (/^([\w.-]+|\[[\da-f:.]+\])$/i.test(host) && port > 0 && port < 65536 ? host + ':' + port : '');
}

/** List of the saved servers with a form for adding and editing */
function pmaServersPanel(change) {
	const panel = ce('div', {className: 'pma-servers'});
	const head = ce('div', {className: 'pma-servers-head'});
	const list = ce('ul');
	const add = ce('button', {type: 'button', textContent: 'Add server'});
	const form = ce('form', {hidden: true, noValidate: true});
	const problem = ce('p', {className: 'pma-problem'});
	const ssl = ce('input', {type: 'checkbox', name: 'ssl'});
	let edited = -1;
	problem.setAttribute('role', 'alert');
	head.append(ce('b', {textContent: 'Saved servers'}), add);
	for (const [name, text, placeholder] of [['title', 'Name', 'Live server'], ['host', 'Host', 'db.example.com'], ['port', 'Port', '5432'], ['user', 'Username', 'postgres'], ['db', 'Database', 'optional']]) {
		const label = ce('label', {className: 'pma-server-' + name});
		label.append(ce('span', {textContent: text}), ce('input', {name, placeholder, autocomplete: 'off', autocapitalize: 'off', spellcheck: false, inputMode: (name == 'port' ? 'numeric' : 'text')}));
		form.append(label);
	}
	const colors = ce('fieldset', {className: 'pma-colors'});
	colors.append(ce('legend', {textContent: 'Color of the top bar'}));
	for (const color of ['', ...pmaColors]) {
		const label = ce('label', {title: color || 'none'});
		const input = ce('input', {type: 'radio', name: 'color', value: color});
		input.setAttribute('aria-label', label.title);
		label.append(input, ce('span', {className: 'pma-dot ' + pmaServerColor({color})}));
		colors.append(label);
	}
	form.append(colors);
	const sslLabel = ce('label', {className: 'pma-server-ssl'});
	sslLabel.append(ssl, ' Require SSL (encrypted connection)');
	const buttons = ce('p');
	const cancel = ce('button', {type: 'button', textContent: 'Cancel'});
	buttons.append(ce('input', {type: 'submit', value: 'Save server', className: 'pma-primary'}), cancel);
	form.append(sslLabel, problem, buttons);
	const field = name => form.elements[name];

	const save = servers => {
		localStorage.setItem('pma-servers', JSON.stringify(servers));
		pmaServersSsl();
		show();
		change && change();
	};
	const open = (server, index) => {
		const match = /^(.*):(\d+)$/.exec(server.host || '') || [];
		edited = index;
		field('title').value = server.name || '';
		field('host').value = match[1] || '';
		field('port').value = match[2] || '';
		field('user').value = server.user || '';
		field('db').value = server.db || '';
		ssl.checked = !!server.ssl;
		form.querySelectorAll('[name=color]').forEach(input => input.checked = (input.value == (pmaServerColor(server) ? server.color : '')));
		ssl.pmaTouched = index >= 0;
		problem.textContent = '';
		form.hidden = false;
		add.hidden = true;
		field('title').focus();
	};
	const close = () => {
		form.hidden = true;
		add.hidden = false;
		panel.pmaDone && panel.pmaDone();
	};
	const show = () => {
		const servers = pmaServers();
		const active = pmaServerActive();
		list.replaceChildren(...servers.map((server, i) => {
			const li = ce('li');
			const link = ce('a', {href: pmaServerUrl(server)});
			i == active && link.setAttribute('aria-current', 'true');
			link.append(ce('i', {className: 'pma-dot ' + pmaServerColor(server)}), ce('b', {textContent: server.name}), ce('span', {textContent: server.user + '@' + server.host + (server.db ? ' / ' + server.db : '') + (server.ssl ? ' · SSL' : '')}));
			const edit = ce('button', {type: 'button', textContent: 'Edit', title: 'Edit ' + server.name});
			edit.onclick = () => open(server, i);
			const remove = ce('button', {type: 'button', className: 'pma-remove', textContent: '×', title: 'Remove ' + server.name + ' from this list'});
			remove.setAttribute('aria-label', remove.title);
			remove.onclick = () => {
				if (confirm('Remove "' + server.name + '" from this list?\n\nThe server and its databases stay as they are.')) {
					close();
					save(pmaServers().filter((_, j) => j != i));
				}
			};
			li.append(link, edit, remove);
			return li;
		}));
		servers.length || list.append(ce('li', {className: 'pma-hint', textContent: 'No saved servers yet.'}));
		list.scrollTop = (list.children[active] || list).offsetTop - list.offsetTop;
	};
	add.onclick = () => open({}, -1);
	cancel.onclick = close;
	ssl.onchange = () => ssl.pmaTouched = true;
	field('host').addEventListener('input', () => {
		if (!ssl.pmaTouched) {
			ssl.checked = pmaServerRemote(field('host').value);
		}
	});
	form.addEventListener('submit', event => {
		event.preventDefault();
		event.stopPropagation();
		const host = pmaServerHost(field('host').value, field('port').value);
		const user = field('user').value.trim();
		problem.textContent = (!host ? 'Fill in a valid host and port, e.g. db.example.com and 5432.' : (!user ? 'Fill in the username.' : ''));
		if (problem.textContent) {
			field(host ? 'user' : 'host').focus();
			return;
		}
		const servers = pmaServers();
		const server = {name: field('title').value.trim() || host, host, user, db: field('db').value.trim(), ssl: ssl.checked, color: field('color').value};
		edited < 0 ? servers.push(server) : servers[edited] = server;
		close();
		save(servers);
	});
	panel.append(head, list, form);
	panel.pmaOpen = open;
	panel.pmaClose = close;
	show();
	return panel;
}

/** Servers on the login page and a switch in the sidebar */
function pmaServersSetup() {
	pmaServersSsl();
	const params = new URLSearchParams(location.search);
	const username = qs('#username');
	if (username) {
		username.form.before(pmaServersPanel());
		username.value && username.form['auth[password]'].focus();
		const error = qs('#content .error');
		if (error && error.textContent.includes('no password supplied')) { // a server was opened from the list
			error.className = 'message';
			error.textContent = 'Enter the password for ' + username.value + '@' + (params.get('pgsql') || 'localhost') + '.';
		}
		return;
	}
	const databases = qs('#menu .pma-dbs');
	if (!databases) {
		return;
	}
	const host = params.get('pgsql') || 'localhost';
	const dialog = ce('dialog', {className: 'pma-dialog'});
	const box = ce('details', {className: 'pma-serverlist', open: localStorage.getItem('pma-servers-closed') != '1'});
	const summary = ce('summary');
	const list = ce('ul');
	const badge = ce('b', {id: 'pma-badge'});
	const bar = qs('#breadcrumb');
	const fill = () => {
		const servers = pmaServers();
		const active = pmaServerActive();
		const current = servers[active];
		summary.replaceChildren('Server: ', ce('b', {textContent: (current ? current.name : params.get('username') + '@' + host)}));
		list.replaceChildren(...servers.map((server, i) => {
			const li = ce('li');
			const link = ce('a', {href: pmaServerUrl(server), title: server.user + '@' + server.host});
			i == active && link.setAttribute('aria-current', 'true');
			link.append(ce('i', {className: 'pma-dot ' + pmaServerColor(server)}), server.name);
			li.append(link);
			return li;
		}));
		save.hidden = !!current;
		badge.textContent = (current ? current.name : '');
		bar && (bar.className = pmaServerColor(current));
	};
	const panel = pmaServersPanel(fill);
	const button = (text, onclick) => ce('button', {type: 'button', textContent: text, onclick});
	const save = button('Save this server', () => {
		dialog.showModal();
		panel.pmaDone = () => dialog.close();
		panel.pmaOpen({host: pmaServerHost(host, ''), user: params.get('username'), ssl: pmaServerRemote(host)}, -1);
	});
	const manage = button('Add or edit', () => {
		panel.pmaDone = null;
		panel.pmaClose();
		dialog.showModal();
		const current = qs('a[aria-current]', dialog);
		current && current.parentNode.scrollIntoView({block: 'nearest'});
	});
	const buttons = ce('p', {className: 'pma-serverbuttons'});
	buttons.append(save, manage);
	box.append(summary, list, buttons);
	box.addEventListener('toggle', () => localStorage.setItem('pma-servers-closed', (box.open ? '' : '1')));
	dialog.append(panel, button('Close', () => dialog.close()));
	document.body.append(dialog);
	databases.before(box);
	bar && bar.prepend(badge);
	fill();
}

/** NULL checkbox on the edit page, Adminer has it only in the list of functions */
function pmaNullBoxes() {
	for (const select of qsa('#form select[name^="function["]')) {
		if (![...select.options].some(option => option.value == 'NULL')) {
			continue;
		}
		const box = ce('input', {type: 'checkbox'});
		const label = ce('label', {className: 'pma-null'});
		const sync = () => box.checked = (select.value == 'NULL');
		const row = select.closest('tr');
		let previous = '';
		label.append(box, ' NULL');
		row.lastElementChild.append(label);
		box.onchange = () => {
			previous = (select.value == 'NULL' ? previous : select.value);
			select.value = (box.checked ? 'NULL' : previous);
			select.dispatchEvent(new Event('change', {bubbles: true}));
			sync();
		};
		for (const type of ['input', 'change', 'click']) { // typing a value turns NULL off
			row.addEventListener(type, () => setTimeout(sync));
		}
		sync();
	}
}

document.addEventListener('DOMContentLoaded', () => {
	pmaServersSetup();
	pmaNullBoxes();
	const target = qs('select[name=target]');
	const legend = target && qs('legend', target.closest('fieldset'));
	if (legend && /[?&]ns=/.test(location.search) && legend.firstChild.data == 'Move to another database ') {
		legend.firstChild.data = 'Move to another schema '; // Adminer lists the schemas here
	}
	const database = /[?&]database=/.test(location.search) && qs('#form input[name=name], #content form input[name=name]');
	if (database) {
		database.placeholder = 'Database name';
		database.setAttribute('aria-label', database.placeholder);
	}
	for (const note of qsa('#content > div:is(.message, .error)')) {
		note.append(pmaCloseButton(() => note.remove()));
	}
	pmaDataPage();
	pmaOtherPages();
	const data = qs('#table');
	if (data && data.tBodies[0]) {
		pmaRowButtons(data);
		new MutationObserver(() => pmaRowButtons(data)).observe(data.tBodies[0], {childList: true}); // Load more data
		if (qs('td[data-text]', data)) {
			data.closest('.scrollable, form').before(ce('p', {className: 'pma-hint', textContent: 'Double-click a cell to edit it. Enter or clicking elsewhere saves, Esc cancels.'}));
		}
		pmaCheckAll(data.closest('form'), '^check\\[');
	}
	const all = qs('#check-all');
	if (all && qs('input[name=drop]', all.form)) {
		pmaTableButtons(all.closest('table'));
		pmaTableFilter(all.closest('table'));
		for (const [name, label] of [['truncate', 'Empty'], ['drop', 'Drop']]) {
			all.form[name].value = label;
			all.form[name].classList.add('pma-danger');
		}
		pmaCheckAll(all.form, '^(tables|views)\\[');
	}
	const db = qs('input[name="db[]"]');
	if (db) {
		pmaCheckAll(db.form, '^db\\[');
	}
	pmaSearchDefaults();
	const search = qs('#fieldset-search');
	search && search.addEventListener('input', () => setTimeout(pmaSearchDefaults)); // typing adds another search row
	const go = qs('#fieldset-search') && [...qsa('input[type=submit]', qs('#fieldset-search').closest('form'))].find(button => !button.name);
	if (go) {
		go.value = 'Go'; // runs the search, sort and limit
	}
	for (const form of qsa('#content > form')) {
		const scroll = qs('input[name=query]', form) && qs('.scrollable', form);
		const table = scroll && pmaSqlTable(form);
		if (scroll && table !== null && qs('tbody tr', scroll) && pmaSqlRow(qs('tbody tr', scroll), table)) {
			scroll.before(ce('p', {className: 'pma-hint', textContent: 'Double-click a cell to edit it. Enter or clicking elsewhere saves, Esc cancels.'}));
		}
	}
	const back = qs('#pma-back');
	if (back && history.length > 1 && document.referrer.startsWith(location.origin)) {
		back.addEventListener('click', event => {
			if (!isCtrl(event) && !event.shiftKey) {
				event.preventDefault();
				history.back();
			}
		});
	}
	const side = qs('#filter-field');
	if (side) {
		side.placeholder = 'Filter tables';
		side.setAttribute('aria-label', side.placeholder);
	}
	pmaTableLinks(qs('#tables'));
	pmaSidebar();
	pmaExportLabels();
	pmaExport();
	pmaImport();
	pmaOpenHash();
});
