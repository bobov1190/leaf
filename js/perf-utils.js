// ══════════════════════════════════════════════════════════════════
// PERF-UTILS.JS — Performance utilities for DOM batching and debouncing
// ══════════════════════════════════════════════════════════════════

const PerfUtils = (() => {
    
    /**
     * Enhanced debounce with leading and trailing edge support
     * @param {Function} func - Function to debounce
     * @param {number} wait - Wait time in ms
     * @param {Object} options - { leading, trailing }
     */
    function debounce(func, wait, { leading = false, trailing = true } = {}) {
        let timeout;
        let result;
        
        return function debounced(...args) {
            const context = this;
            const later = () => {
                timeout = null;
                if (trailing) result = func.apply(context, args);
            };
            
            const callNow = leading && !timeout;
            clearTimeout(timeout);
            timeout = setTimeout(later, wait);
            
            if (callNow) result = func.apply(context, args);
            
            return result;
        };
    }

    /**
     * Throttle function calls
     * @param {Function} func - Function to throttle
     * @param {number} wait - Wait time in ms
     */
    function throttle(func, wait) {
        let timeout;
        let previous = 0;
        
        return function throttled(...args) {
            const now = Date.now();
            const remaining = wait - (now - previous);
            const context = this;
            
            if (remaining <= 0 || remaining > wait) {
                if (timeout) {
                    clearTimeout(timeout);
                    timeout = null;
                }
                previous = now;
                func.apply(context, args);
            } else if (!timeout) {
                timeout = setTimeout(() => {
                    previous = Date.now();
                    timeout = null;
                    func.apply(context, args);
                }, remaining);
            }
        };
    }

    /**
     * Batch DOM updates using DocumentFragment
     * @param {HTMLElement} container - Parent element
     * @param {Array} items - Items to render
     * @param {Function} renderFn - Function that returns HTMLElement for each item
     */
    function batchDOMInsert(container, items, renderFn) {
        const fragment = document.createDocumentFragment();
        
        items.forEach(item => {
            const element = renderFn(item);
            if (element) fragment.appendChild(element);
        });
        
        container.appendChild(fragment);
    }

    /**
     * Request idle callback with fallback
     */
    const requestIdleCallback = window.requestIdleCallback || function(cb) {
        return setTimeout(cb, 1);
    };

    /**
     * Measure performance of a function
     * @param {string} label - Performance label
     * @param {Function} func - Function to measure
     */
    async function measure(label, func) {
        const start = performance.now();
        const result = await func();
        const end = performance.now();
        console.log(`⏱️ ${label}: ${(end - start).toFixed(2)}ms`);
        return result;
    }

    // Public API
    return {
        debounce,
        throttle,
        batchDOMInsert,
        requestIdleCallback,
        measure
    };
})();

// Make it globally available
window.PerfUtils = PerfUtils;

console.log('⚡ Performance utils loaded');
