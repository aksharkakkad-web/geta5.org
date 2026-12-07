let editorModule;
function loadMathfield() {
  editorModule ??= import('./mathlive/mathlive.min.mjs').then(({ MathfieldElement }) => {
    MathfieldElement.fontsDirectory = new URL('./mathlive/fonts/', import.meta.url).href;
    MathfieldElement.soundsDirectory = null;
    MathfieldElement.computeEngine = null;
    return MathfieldElement;
  }).catch(error => {
    editorModule = undefined;
    throw error;
  });
  return editorModule;
}

function configureField(field) {
  field.menuItems = [];
  field.keybindings = field.keybindings.filter(({ command }) =>
    !Array.isArray(command) || command[0] !== 'switchMode' || command[1] !== 'latex');
  field.addEventListener('click', () => {
    if (!field.hasFocus()) field.focus();
  });
}

function bindArrows(container, field) {
  for (const button of container.querySelectorAll('[data-math-move]')) {
    button.hidden = false;
    button.disabled = false;
    button.addEventListener('click', () => {
      field.focus();
      field.executeCommand(button.dataset.mathMove);
    });
  }
}

function numericValue(latex) {
  const fraction = /^([+-]?)\\frac(?:\{([+-]?\d+)\}|(\d))(?:\{([+-]?\d+)\}|(\d))$/.exec(latex);
  if (!fraction) return latex;
  const [, sign, groupedTop, top, groupedBottom, bottom] = fraction;
  const numerator = groupedTop ?? top;
  // Leave sign handling to the existing rational grader by placing the single
  // combined sign on the numerator. A denominator may also be negative.
  const negative = (sign === '-') !== numerator.startsWith('-');
  return (negative ? '-' : '') + numerator.replace(/^[+-]/, '') + '/' + (groupedBottom ?? bottom);
}

function numericLatex(value) {
  const fraction = /^([+-]?\d+)\s*\/\s*([+-]?\d+)$/.exec(value.trim());
  return fraction ? String.raw`\frac{${fraction[1]}}{${fraction[2]}}` : value;
}

async function mountNumeric(container) {
  const input = container.querySelector('input[data-accepted]');
  try {
    const MathfieldElement = await loadMathfield();
    const field = new MathfieldElement();
    const label = input.parentElement;
    field.setAttribute('aria-label', label.textContent.trim());
    field.mathVirtualKeyboardPolicy = 'auto';
    field.value = numericLatex(input.value);
    label.after(field);
    try {
      configureField(field);
    } catch (error) {
      field.remove();
      throw error;
    }
    const wasFocused = document.activeElement === input;
    input.required = false;
    input.hidden = true;
    label.addEventListener('click', event => {
      event.preventDefault();
      field.focus();
    });
    if (wasFocused) {
      field.focus();
      field.executeCommand('moveToMathfieldEnd');
    }

    const sync = () => {
      const value = numericValue(field.value);
      if (input.value === value) return false;
      input.value = value;
      return true;
    };
    field.addEventListener('input', event => {
      if (!sync()) event.stopPropagation();
    });
    input.form.addEventListener('submit', sync, { capture: true });
    field.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      input.form.requestSubmit();
    });
    bindArrows(container, field);
    for (const button of container.querySelectorAll('[data-insert]')) {
      button.addEventListener('click', () => {
        field.focus();
        const key = button.dataset.insert;
        field.insert(key === '/' ? String.raw`\frac{#@}{#?}` : key, {
          format: 'latex', selectionMode: 'placeholder',
        });
      });
    }
  } catch (error) {
    console.error('Calc numeric editor initialization failed:', error);
  }
}

const numericFields = document.querySelectorAll('.calc-answer-field');
if (numericFields.length) {
  const visibleFields = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      visibleFields.unobserve(entry.target);
      mountNumeric(entry.target);
    }
  }, { rootMargin: '160px' });
  for (const field of numericFields) visibleFields.observe(field);
}

document.querySelectorAll('.calc-expression').forEach(editor => {
  const host = editor.querySelector('[data-expression-host]');
  const buttons = [...editor.querySelectorAll('[data-insert-notation]')];
  const status = host.querySelector('[role=status]');

  async function mount() {
    if (!editor.open || host.querySelector('math-field')) return;
    status.textContent = 'Loading math editor…';
    try {
      const MathfieldElement = await loadMathfield();
      if (!editor.open || host.querySelector('math-field')) return;
      const field = new MathfieldElement();
      field.setAttribute('aria-labelledby', host.id + '-label');
      field.setAttribute('aria-describedby', host.id + '-help');
      field.setAttribute('aria-label', 'Your expression');
      field.mathVirtualKeyboardPolicy = 'auto';
      host.replaceChildren(field);
      configureField(field);
      bindArrows(editor, field);
      for (const button of buttons) {
        button.disabled = false;
        button.addEventListener('click', () => {
          field.focus();
          field.insert(button.dataset.insertNotation, { format: 'latex', selectionMode: 'placeholder' });
        });
      }
    } catch (error) {
      console.error('Calc math editor initialization failed:', error);
      status.textContent = 'The math editor couldn’t load. Reopen it to try again.';
      host.replaceChildren(status);
    }
  }

  editor.addEventListener('toggle', mount);
  mount();
});
