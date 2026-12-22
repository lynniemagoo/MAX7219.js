var generator = (function () {
    'use strict';

    function noop() { }
    function run(fn) {
        return fn();
    }
    function blank_object() {
        return Object.create(null);
    }
    function run_all(fns) {
        fns.forEach(run);
    }
    function is_function(thing) {
        return typeof thing === 'function';
    }
    function safe_not_equal(a, b) {
        return a != a ? b == b : a !== b || ((a && typeof a === 'object') || typeof a === 'function');
    }
    function is_empty(obj) {
        return Object.keys(obj).length === 0;
    }

    function append(target, node) {
        target.appendChild(node);
    }
    function insert(target, node, anchor) {
        target.insertBefore(node, anchor || null);
    }
    function detach(node) {
        node.parentNode.removeChild(node);
    }
    function destroy_each(iterations, detaching) {
        for (let i = 0; i < iterations.length; i += 1) {
            if (iterations[i])
                iterations[i].d(detaching);
        }
    }
    function element(name) {
        return document.createElement(name);
    }
    function text(data) {
        return document.createTextNode(data);
    }
    function space() {
        return text(' ');
    }
    function listen(node, event, handler, options) {
        node.addEventListener(event, handler, options);
        return () => node.removeEventListener(event, handler, options);
    }
    function attr(node, attribute, value) {
        if (value == null)
            node.removeAttribute(attribute);
        else if (node.getAttribute(attribute) !== value)
            node.setAttribute(attribute, value);
    }
    function children(element) {
        return Array.from(element.childNodes);
    }
    function set_data(text, data) {
        data = '' + data;
        if (text.wholeText !== data)
            text.data = data;
    }
    function toggle_class(element, name, toggle) {
        element.classList[toggle ? 'add' : 'remove'](name);
    }

    let current_component;
    function set_current_component(component) {
        current_component = component;
    }

    const dirty_components = [];
    const binding_callbacks = [];
    const render_callbacks = [];
    const flush_callbacks = [];
    const resolved_promise = Promise.resolve();
    let update_scheduled = false;
    function schedule_update() {
        if (!update_scheduled) {
            update_scheduled = true;
            resolved_promise.then(flush);
        }
    }
    function add_render_callback(fn) {
        render_callbacks.push(fn);
    }
    let flushing = false;
    const seen_callbacks = new Set();
    function flush() {
        if (flushing)
            return;
        flushing = true;
        do {
            // first, call beforeUpdate functions
            // and update components
            for (let i = 0; i < dirty_components.length; i += 1) {
                const component = dirty_components[i];
                set_current_component(component);
                update(component.$$);
            }
            set_current_component(null);
            dirty_components.length = 0;
            while (binding_callbacks.length)
                binding_callbacks.pop()();
            // then, once components are updated, call
            // afterUpdate functions. This may cause
            // subsequent updates...
            for (let i = 0; i < render_callbacks.length; i += 1) {
                const callback = render_callbacks[i];
                if (!seen_callbacks.has(callback)) {
                    // ...so guard against infinite loops
                    seen_callbacks.add(callback);
                    callback();
                }
            }
            render_callbacks.length = 0;
        } while (dirty_components.length);
        while (flush_callbacks.length) {
            flush_callbacks.pop()();
        }
        update_scheduled = false;
        flushing = false;
        seen_callbacks.clear();
    }
    function update($$) {
        if ($$.fragment !== null) {
            $$.update();
            run_all($$.before_update);
            const dirty = $$.dirty;
            $$.dirty = [-1];
            $$.fragment && $$.fragment.p($$.ctx, dirty);
            $$.after_update.forEach(add_render_callback);
        }
    }
    const outroing = new Set();
    function transition_in(block, local) {
        if (block && block.i) {
            outroing.delete(block);
            block.i(local);
        }
    }

    const globals = (typeof window !== 'undefined'
        ? window
        : typeof globalThis !== 'undefined'
            ? globalThis
            : global);
    function mount_component(component, target, anchor) {
        const { fragment, on_mount, on_destroy, after_update } = component.$$;
        fragment && fragment.m(target, anchor);
        // onMount happens before the initial afterUpdate
        add_render_callback(() => {
            const new_on_destroy = on_mount.map(run).filter(is_function);
            if (on_destroy) {
                on_destroy.push(...new_on_destroy);
            }
            else {
                // Edge case - component was destroyed immediately,
                // most likely as a result of a binding initialising
                run_all(new_on_destroy);
            }
            component.$$.on_mount = [];
        });
        after_update.forEach(add_render_callback);
    }
    function destroy_component(component, detaching) {
        const $$ = component.$$;
        if ($$.fragment !== null) {
            run_all($$.on_destroy);
            $$.fragment && $$.fragment.d(detaching);
            // TODO null out other refs, including component.$$ (but need to
            // preserve final state?)
            $$.on_destroy = $$.fragment = null;
            $$.ctx = [];
        }
    }
    function make_dirty(component, i) {
        if (component.$$.dirty[0] === -1) {
            dirty_components.push(component);
            schedule_update();
            component.$$.dirty.fill(0);
        }
        component.$$.dirty[(i / 31) | 0] |= (1 << (i % 31));
    }
    function init(component, options, instance, create_fragment, not_equal, props, dirty = [-1]) {
        const parent_component = current_component;
        set_current_component(component);
        const prop_values = options.props || {};
        const $$ = component.$$ = {
            fragment: null,
            ctx: null,
            // state
            props,
            update: noop,
            not_equal,
            bound: blank_object(),
            // lifecycle
            on_mount: [],
            on_destroy: [],
            before_update: [],
            after_update: [],
            context: new Map(parent_component ? parent_component.$$.context : []),
            // everything else
            callbacks: blank_object(),
            dirty,
            skip_bound: false
        };
        let ready = false;
        $$.ctx = instance
            ? instance(component, prop_values, (i, ret, ...rest) => {
                const value = rest.length ? rest[0] : ret;
                if ($$.ctx && not_equal($$.ctx[i], $$.ctx[i] = value)) {
                    if (!$$.skip_bound && $$.bound[i])
                        $$.bound[i](value);
                    if (ready)
                        make_dirty(component, i);
                }
                return ret;
            })
            : [];
        $$.update();
        ready = true;
        run_all($$.before_update);
        // `false` as a special case of no DOM component
        $$.fragment = create_fragment ? create_fragment($$.ctx) : false;
        if (options.target) {
            if (options.hydrate) {
                const nodes = children(options.target);
                // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
                $$.fragment && $$.fragment.l(nodes);
                nodes.forEach(detach);
            }
            else {
                // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
                $$.fragment && $$.fragment.c();
            }
            if (options.intro)
                transition_in(component.$$.fragment);
            mount_component(component, options.target, options.anchor);
            flush();
        }
        set_current_component(parent_component);
    }
    /**
     * Base class for Svelte components. Used when dev=false.
     */
    class SvelteComponent {
        $destroy() {
            destroy_component(this, 1);
            this.$destroy = noop;
        }
        $on(type, callback) {
            const callbacks = (this.$$.callbacks[type] || (this.$$.callbacks[type] = []));
            callbacks.push(callback);
            return () => {
                const index = callbacks.indexOf(callback);
                if (index !== -1)
                    callbacks.splice(index, 1);
            };
        }
        $set($$props) {
            if (this.$$set && !is_empty($$props)) {
                this.$$.skip_bound = true;
                this.$$set($$props);
                this.$$.skip_bound = false;
            }
        }
    }

    /* docs/Generator.svelte generated by Svelte v3.31.2 */

    const { document: document_1 } = globals;

    function add_css() {
    	var style = element("style");
    	style.id = "svelte-cq9cel-style";
    	style.textContent = ".container.svelte-cq9cel.svelte-cq9cel{display:flex;flex-direction:column;justify-content:center;align-items:center;height:100vh;width:100vw;font-family:sans-serif}.color-picker.svelte-cq9cel.svelte-cq9cel{display:flex;align-items:center;gap:8px;margin-bottom:12px;font-size:16px}.swatch.svelte-cq9cel.svelte-cq9cel{height:24px;width:24px;padding:0;border-radius:50%;border:1px solid #555;cursor:pointer}.swatch.selected.svelte-cq9cel.svelte-cq9cel{border:2px solid black;box-shadow:0 0 0 1px black}.display.svelte-cq9cel.svelte-cq9cel{display:flex}textarea.svelte-cq9cel.svelte-cq9cel{position:absolute;left:-400px}.display.svelte-cq9cel>div.svelte-cq9cel{background-color:black}.led.svelte-cq9cel.svelte-cq9cel{height:32px;width:32px;margin:2px;border-radius:16px;background-color:grey;cursor:pointer}.controls.svelte-cq9cel.svelte-cq9cel{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin-top:12px}.controls.svelte-cq9cel button.svelte-cq9cel{font-size:16px;padding:10px 18px;border:2px solid darkslategrey;background:none;box-shadow:none;border-radius:0px;cursor:pointer}.controls.svelte-cq9cel button.svelte-cq9cel:hover{background:darkslategrey;color:white}.export-option.svelte-cq9cel.svelte-cq9cel{display:flex;align-items:center;gap:6px;margin-top:10px;font-size:15px;cursor:pointer}";
    	append(document_1.head, style);
    }

    function get_each_context(ctx, list, i) {
    	const child_ctx = ctx.slice();
    	child_ctx[15] = list[i];
    	child_ctx[17] = i;
    	return child_ctx;
    }

    function get_each_context_1(ctx, list, i) {
    	const child_ctx = ctx.slice();
    	child_ctx[18] = list[i];
    	child_ctx[20] = i;
    	return child_ctx;
    }

    function get_each_context_2(ctx, list, i) {
    	const child_ctx = ctx.slice();
    	child_ctx[21] = list[i];
    	return child_ctx;
    }

    // (4:2) {#each colors as color}
    function create_each_block_2(ctx) {
    	let button;
    	let mounted;
    	let dispose;

    	function click_handler() {
    		return /*click_handler*/ ctx[11](/*color*/ ctx[21]);
    	}

    	return {
    		c() {
    			button = element("button");
    			attr(button, "type", "button");
    			attr(button, "class", "swatch svelte-cq9cel");
    			attr(button, "style", "background-color: " + /*color*/ ctx[21]);
    			attr(button, "aria-label", /*color*/ ctx[21]);
    			toggle_class(button, "selected", /*selectedColor*/ ctx[3] === /*color*/ ctx[21]);
    		},
    		m(target, anchor) {
    			insert(target, button, anchor);

    			if (!mounted) {
    				dispose = listen(button, "click", click_handler);
    				mounted = true;
    			}
    		},
    		p(new_ctx, dirty) {
    			ctx = new_ctx;

    			if (dirty & /*selectedColor*/ 8) {
    				toggle_class(button, "selected", /*selectedColor*/ ctx[3] === /*color*/ ctx[21]);
    			}
    		},
    		d(detaching) {
    			if (detaching) detach(button);
    			mounted = false;
    			dispose();
    		}
    	};
    }

    // (19:3) {#each r as c, i2}
    function create_each_block_1(ctx) {
    	let div;
    	let mounted;
    	let dispose;

    	function click_handler_1() {
    		return /*click_handler_1*/ ctx[12](/*i*/ ctx[17], /*i2*/ ctx[20]);
    	}

    	return {
    		c() {
    			div = element("div");
    			attr(div, "class", "led svelte-cq9cel");
    			attr(div, "style", /*matrix*/ ctx[4][/*i*/ ctx[17]][/*i2*/ ctx[20]] === 1 ? "background-color: " + /*selectedColor*/ ctx[3] : "");
    		},
    		m(target, anchor) {
    			insert(target, div, anchor);

    			if (!mounted) {
    				dispose = listen(div, "click", click_handler_1);
    				mounted = true;
    			}
    		},
    		p(new_ctx, dirty) {
    			ctx = new_ctx;

    			if (dirty & /*matrix, selectedColor*/ 24) {
    				attr(div, "style", /*matrix*/ ctx[4][/*i*/ ctx[17]][/*i2*/ ctx[20]] === 1 ? "background-color: " + /*selectedColor*/ ctx[3] : "");
    			}
    		},
    		d(detaching) {
    			if (detaching) detach(div);
    			mounted = false;
    			dispose();
    		}
    	};
    }

    // (17:2) {#each matrix as r, i}
    function create_each_block(ctx) {
    	let div;
    	let t;
    	let each_value_1 = /*r*/ ctx[15];
    	let each_blocks = [];

    	for (let i = 0; i < each_value_1.length; i += 1) {
    		each_blocks[i] = create_each_block_1(get_each_context_1(ctx, each_value_1, i));
    	}

    	return {
    		c() {
    			div = element("div");

    			for (let i = 0; i < each_blocks.length; i += 1) {
    				each_blocks[i].c();
    			}

    			t = space();
    			attr(div, "class", "svelte-cq9cel");
    		},
    		m(target, anchor) {
    			insert(target, div, anchor);

    			for (let i = 0; i < each_blocks.length; i += 1) {
    				each_blocks[i].m(div, null);
    			}

    			append(div, t);
    		},
    		p(ctx, dirty) {
    			if (dirty & /*matrix, selectedColor, toggle*/ 56) {
    				each_value_1 = /*r*/ ctx[15];
    				let i;

    				for (i = 0; i < each_value_1.length; i += 1) {
    					const child_ctx = get_each_context_1(ctx, each_value_1, i);

    					if (each_blocks[i]) {
    						each_blocks[i].p(child_ctx, dirty);
    					} else {
    						each_blocks[i] = create_each_block_1(child_ctx);
    						each_blocks[i].c();
    						each_blocks[i].m(div, t);
    					}
    				}

    				for (; i < each_blocks.length; i += 1) {
    					each_blocks[i].d(1);
    				}

    				each_blocks.length = each_value_1.length;
    			}
    		},
    		d(detaching) {
    			if (detaching) detach(div);
    			destroy_each(each_blocks, detaching);
    		}
    	};
    }

    function create_fragment(ctx) {
    	let div3;
    	let div0;
    	let span;
    	let t1;
    	let t2;
    	let div1;
    	let t3;
    	let textarea;
    	let textarea_value_value;
    	let t4;
    	let div2;
    	let button0;
    	let t6;
    	let button1;
    	let t8;
    	let button2;
    	let t10;
    	let button3;
    	let t12;
    	let button4;
    	let t13;
    	let t14;
    	let label;
    	let input;
    	let t15;
    	let mounted;
    	let dispose;
    	let each_value_2 = /*colors*/ ctx[5];
    	let each_blocks_1 = [];

    	for (let i = 0; i < each_value_2.length; i += 1) {
    		each_blocks_1[i] = create_each_block_2(get_each_context_2(ctx, each_value_2, i));
    	}

    	let each_value = /*matrix*/ ctx[4];
    	let each_blocks = [];

    	for (let i = 0; i < each_value.length; i += 1) {
    		each_blocks[i] = create_each_block(get_each_context(ctx, each_value, i));
    	}

    	return {
    		c() {
    			div3 = element("div");
    			div0 = element("div");
    			span = element("span");
    			span.textContent = "Select LEDs color:";
    			t1 = space();

    			for (let i = 0; i < each_blocks_1.length; i += 1) {
    				each_blocks_1[i].c();
    			}

    			t2 = space();
    			div1 = element("div");

    			for (let i = 0; i < each_blocks.length; i += 1) {
    				each_blocks[i].c();
    			}

    			t3 = space();
    			textarea = element("textarea");
    			t4 = space();
    			div2 = element("div");
    			button0 = element("button");
    			button0.textContent = "Rotate 90° CCW";
    			t6 = space();
    			button1 = element("button");
    			button1.textContent = "Rotate 90° CW";
    			t8 = space();
    			button2 = element("button");
    			button2.textContent = "Invert";
    			t10 = space();
    			button3 = element("button");
    			button3.textContent = "Clear";
    			t12 = space();
    			button4 = element("button");
    			t13 = text(/*buttonText*/ ctx[1]);
    			t14 = space();
    			label = element("label");
    			input = element("input");
    			t15 = text(" Rotate exported matrix 90° CCW (for CW wired displays)");
    			attr(div0, "class", "color-picker svelte-cq9cel");
    			attr(div1, "class", "display svelte-cq9cel");
    			textarea.value = textarea_value_value = "\n\t" + JSON.stringify(/*rotateExportCCW*/ ctx[2] ? /*matrix*/ ctx[4].map((_, c) => /*matrix*/ ctx[4].map(r => r[c])) : /*matrix*/ ctx[4].map(col => col.slice().reverse())) + "\n\t";
    			attr(textarea, "class", "svelte-cq9cel");
    			attr(button0, "type", "button");
    			attr(button0, "class", "svelte-cq9cel");
    			attr(button1, "type", "button");
    			attr(button1, "class", "svelte-cq9cel");
    			attr(button2, "type", "button");
    			attr(button2, "class", "svelte-cq9cel");
    			attr(button3, "type", "button");
    			attr(button3, "class", "svelte-cq9cel");
    			attr(button4, "type", "button");
    			attr(button4, "class", "svelte-cq9cel");
    			attr(div2, "class", "controls svelte-cq9cel");
    			attr(input, "type", "checkbox");
    			attr(label, "class", "export-option svelte-cq9cel");
    			attr(div3, "class", "container svelte-cq9cel");
    		},
    		m(target, anchor) {
    			insert(target, div3, anchor);
    			append(div3, div0);
    			append(div0, span);
    			append(div0, t1);

    			for (let i = 0; i < each_blocks_1.length; i += 1) {
    				each_blocks_1[i].m(div0, null);
    			}

    			append(div3, t2);
    			append(div3, div1);

    			for (let i = 0; i < each_blocks.length; i += 1) {
    				each_blocks[i].m(div1, null);
    			}

    			append(div3, t3);
    			append(div3, textarea);
    			/*textarea_binding*/ ctx[13](textarea);
    			append(div3, t4);
    			append(div3, div2);
    			append(div2, button0);
    			append(div2, t6);
    			append(div2, button1);
    			append(div2, t8);
    			append(div2, button2);
    			append(div2, t10);
    			append(div2, button3);
    			append(div2, t12);
    			append(div2, button4);
    			append(button4, t13);
    			append(div3, t14);
    			append(div3, label);
    			append(label, input);
    			input.checked = /*rotateExportCCW*/ ctx[2];
    			append(label, t15);

    			if (!mounted) {
    				dispose = [
    					listen(button0, "click", /*rotateCCW*/ ctx[6]),
    					listen(button1, "click", /*rotateCW*/ ctx[7]),
    					listen(button2, "click", /*invert*/ ctx[8]),
    					listen(button3, "click", /*clear*/ ctx[9]),
    					listen(button4, "click", /*copy*/ ctx[10]),
    					listen(input, "change", /*input_change_handler*/ ctx[14])
    				];

    				mounted = true;
    			}
    		},
    		p(ctx, [dirty]) {
    			if (dirty & /*selectedColor, colors*/ 40) {
    				each_value_2 = /*colors*/ ctx[5];
    				let i;

    				for (i = 0; i < each_value_2.length; i += 1) {
    					const child_ctx = get_each_context_2(ctx, each_value_2, i);

    					if (each_blocks_1[i]) {
    						each_blocks_1[i].p(child_ctx, dirty);
    					} else {
    						each_blocks_1[i] = create_each_block_2(child_ctx);
    						each_blocks_1[i].c();
    						each_blocks_1[i].m(div0, null);
    					}
    				}

    				for (; i < each_blocks_1.length; i += 1) {
    					each_blocks_1[i].d(1);
    				}

    				each_blocks_1.length = each_value_2.length;
    			}

    			if (dirty & /*matrix, selectedColor, toggle*/ 56) {
    				each_value = /*matrix*/ ctx[4];
    				let i;

    				for (i = 0; i < each_value.length; i += 1) {
    					const child_ctx = get_each_context(ctx, each_value, i);

    					if (each_blocks[i]) {
    						each_blocks[i].p(child_ctx, dirty);
    					} else {
    						each_blocks[i] = create_each_block(child_ctx);
    						each_blocks[i].c();
    						each_blocks[i].m(div1, null);
    					}
    				}

    				for (; i < each_blocks.length; i += 1) {
    					each_blocks[i].d(1);
    				}

    				each_blocks.length = each_value.length;
    			}

    			if (dirty & /*rotateExportCCW, matrix*/ 20 && textarea_value_value !== (textarea_value_value = "\n\t" + JSON.stringify(/*rotateExportCCW*/ ctx[2] ? /*matrix*/ ctx[4].map((_, c) => /*matrix*/ ctx[4].map(r => r[c])) : /*matrix*/ ctx[4].map(col => col.slice().reverse())) + "\n\t")) {
    				textarea.value = textarea_value_value;
    			}

    			if (dirty & /*buttonText*/ 2) set_data(t13, /*buttonText*/ ctx[1]);

    			if (dirty & /*rotateExportCCW*/ 4) {
    				input.checked = /*rotateExportCCW*/ ctx[2];
    			}
    		},
    		i: noop,
    		o: noop,
    		d(detaching) {
    			if (detaching) detach(div3);
    			destroy_each(each_blocks_1, detaching);
    			destroy_each(each_blocks, detaching);
    			/*textarea_binding*/ ctx[13](null);
    			mounted = false;
    			run_all(dispose);
    		}
    	};
    }

    function instance($$self, $$props, $$invalidate) {
    	let json;
    	let buttonText = "Copy Matrix to Clipboard";
    	let rotateExportCCW = false;
    	const colors = ["lime", "rgb(255,42,42)", "rgb(255,208,0)", "rgb(41,151,255)", "rgb(240,240,250)"];
    	let selectedColor = colors[0];
    	let matrix = new Array(8).fill(0).map(() => new Array(8).fill(0));

    	function toggle(r, c) {
    		$$invalidate(4, matrix[r][c] = matrix[r][c] ? 0 : 1, matrix);
    	}

    	function rotateCCW() {
    		$$invalidate(4, matrix = matrix.map((_, col) => matrix.map(row => row[col]).reverse()));
    	}

    	function rotateCW() {
    		$$invalidate(4, matrix = matrix.map((_, col) => matrix.map(row => row[7 - col])));
    	}

    	function invert() {
    		$$invalidate(4, matrix = matrix.map(col => col.map(cell => cell ? 0 : 1)));
    	}

    	function clear() {
    		$$invalidate(4, matrix = new Array(8).fill(0).map(() => new Array(8).fill(0)));
    	}

    	function copy() {
    		json.select();
    		document.execCommand("copy");
    		$$invalidate(1, buttonText = "Copied!");

    		setTimeout(
    			() => {
    				$$invalidate(1, buttonText = "Copy Matrix to Clipboard");
    			},
    			2000
    		);
    	}

    	const click_handler = color => $$invalidate(3, selectedColor = color);
    	const click_handler_1 = (i, i2) => toggle(i, i2);

    	function textarea_binding($$value) {
    		binding_callbacks[$$value ? "unshift" : "push"](() => {
    			json = $$value;
    			$$invalidate(0, json);
    		});
    	}

    	function input_change_handler() {
    		rotateExportCCW = this.checked;
    		$$invalidate(2, rotateExportCCW);
    	}

    	return [
    		json,
    		buttonText,
    		rotateExportCCW,
    		selectedColor,
    		matrix,
    		colors,
    		rotateCCW,
    		rotateCW,
    		invert,
    		clear,
    		copy,
    		click_handler,
    		click_handler_1,
    		textarea_binding,
    		input_change_handler
    	];
    }

    class Generator extends SvelteComponent {
    	constructor(options) {
    		super();
    		if (!document_1.getElementById("svelte-cq9cel-style")) add_css();
    		init(this, options, instance, create_fragment, safe_not_equal, {});
    	}
    }

    return Generator;

}());
