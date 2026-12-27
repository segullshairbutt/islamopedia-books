// A search field with a list of options. It turns the text input with the given
// id into a combobox and adds the list after it.
//
//   find(query)      returns the matching items; an empty query returns all
//   toLabel(item)    the text of the input when the item is selected
//   toOption(item)   the content of the item in the list, as an array of nodes
//   emptyText(query) explains why nothing matches
//   onChange(item)   called when the user selects an item, or null when they
//                    change the text again
//   onLeave(query)   may return an item for text that was left unselected
export function createCombobox(id, { find, toLabel, toOption, emptyText, onChange = () => {}, onLeave = () => null }) {
    const input = document.getElementById(id);
    const list = Object.assign(document.createElement("ul"), { id: `${id}-options` });
    const status = Object.assign(document.createElement("p"), { id: `${id}-status`, className: "message" });
    const popup = Object.assign(document.createElement("div"), { className: "popup", hidden: true });

    list.setAttribute("role", "listbox");
    list.setAttribute("aria-label", input.labels[0].textContent);
    status.setAttribute("role", "status");
    popup.append(list, status);
    input.after(popup);
    input.autocomplete = "off";
    input.spellcheck = false;
    for (const [name, value] of Object.entries({
        role: "combobox", "aria-expanded": "false", "aria-controls": list.id, "aria-autocomplete": "list",
    })) input.setAttribute(name, value);

    let selected = null;
    let items = [];
    let activeIndex = -1;

    // Selects an item without calling onChange.
    function select(item) {
        selected = item;
        if (item) input.value = toLabel(item);
    }

    function choose(item) {
        select(item);
        close();
        onChange(item);
    }

    function open() {
        // Show everything again when an item is already selected.
        const query = selected ? "" : input.value;
        items = find(query);
        list.replaceChildren(...items.map((item, index) => {
            const option = Object.assign(document.createElement("li"), { id: `${id}-${index}`, onclick: () => choose(item) });
            option.setAttribute("role", "option");
            option.append(...toOption(item));
            return option;
        }));
        status.textContent = items.length ? "" : emptyText(query);
        popup.hidden = false;
        input.setAttribute("aria-expanded", "true");
        const current = selected ? items.findIndex((item) => toLabel(item) === toLabel(selected)) : -1;
        activate(selected ? current : query.trim() && items.length ? 0 : -1);
    }

    function close() {
        popup.hidden = true;
        input.setAttribute("aria-expanded", "false");
        input.removeAttribute("aria-activedescendant");
    }

    function activate(index) {
        activeIndex = index;
        [...list.children].forEach((option, i) => option.setAttribute("aria-selected", String(i === index)));
        if (index < 0) return input.removeAttribute("aria-activedescendant");
        input.setAttribute("aria-activedescendant", `${id}-${index}`);
        list.children[index].scrollIntoView({ block: "nearest" });
    }

    input.addEventListener("click", () => {
        if (!popup.hidden) return;
        input.select();
        open();
    });

    input.addEventListener("input", () => {
        const hadSelection = selected !== null;
        select(null);
        open();
        if (hadSelection) onChange(null);
    });

    input.addEventListener("keydown", (event) => {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (popup.hidden) return open();
            if (!items.length) return;
            const step = event.key === "ArrowDown" ? 1 : -1;
            activate(activeIndex < 0 ? (step > 0 ? 0 : items.length - 1)
                : (activeIndex + step + items.length) % items.length);
        } else if (event.key === "Enter" && !popup.hidden) {
            event.preventDefault();
            if (activeIndex >= 0) choose(items[activeIndex]);
        } else if (event.key === "Escape" && !popup.hidden) {
            event.preventDefault();
            close();
        }
    });

    // Keep the focus in the field while an option is clicked.
    popup.addEventListener("mousedown", (event) => event.preventDefault());

    input.addEventListener("blur", () => {
        const item = selected ? null : onLeave(input.value);
        if (item) choose(item);
        close();
    });

    return {
        get selected() { return selected; },
        select,
        // Shows changed items if the list is open.
        refresh() { if (!popup.hidden) open(); },
    };
}
