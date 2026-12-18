/**
 * Scroll an element into view, both with the native API and by centering it
 * inside the nearest scrollable ancestor. The manual fallback handles sheets
 * whose scroll container is not picked up by `scrollIntoView`.
 *
 * @param {HTMLElement} element
 * @param {{ block?: "center"|"nearest"|"start"|"end", behavior?: "auto"|"smooth" }} [options]
 */
export function scrollElementIntoView(element, { block = "center", behavior = "smooth" } = {}) {
    if (!(element instanceof HTMLElement)) return;
    element.scrollIntoView?.({ block, inline: "nearest", behavior });

    let container = element.parentElement;
    while (container && container !== document.body) {
        const style =
            typeof getComputedStyle === "function" ? getComputedStyle(container) : null;
        const scrollable =
            style &&
            /(auto|scroll|overlay)/.test(style.overflowY) &&
            container.scrollHeight > container.clientHeight + 1;
        if (scrollable) {
            const rect = element.getBoundingClientRect();
            const containerRect = container.getBoundingClientRect();
            const top =
                container.scrollTop +
                rect.top -
                containerRect.top -
                container.clientHeight / 2 +
                rect.height / 2;
            if (typeof container.scrollTo === "function") {
                container.scrollTo({ top, behavior });
            } else {
                container.scrollTop = top;
            }
            break;
        }
        container = container.parentElement;
    }
}

/**
 * Briefly highlight a row.
 * @param {HTMLElement} element
 */
export function glowElement(element) {
    if (!(element instanceof HTMLElement)) return;
    element.classList.add("wealther-item-glow");
    element.addEventListener("animationend", () => element.classList.remove("wealther-item-glow"), {
        once: true,
    });
}
