import './styles/tokens.css';
import './styles/main.css';
import './styles/mockups.css';

// 1. Типографическая гигиена (правило 4.10): неразрывный пробел после коротких предлогов, союзов и частиц
const SHORT_WORDS_RE = /(^|[\s«„(])(в|на|с|к|о|у|и|а|но|не|за|из|от|до|по|для|же|ли|бы) (?=\S)/giu;

function applyTypographyHygiene(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      const tag = parent.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    }
  });

  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);

  for (const textNode of nodes) {
    let val = textNode.nodeValue;
    if (!val || !val.trim()) continue;
    // Двойной проход для цепочек вроде «но и в», «а не на»
    val = val.replace(SHORT_WORDS_RE, '$1$2\u00A0');
    val = val.replace(SHORT_WORDS_RE, '$1$2\u00A0');
    if (val !== textNode.nodeValue) {
      textNode.nodeValue = val;
    }
  }
}

// 2. Адаптивная стеклянная шапка (IntersectionObserver + точная проверка секции под шапкой)
function initAdaptiveHeader() {
  const header = document.querySelector('.site-header');
  const mobilePanel = document.getElementById('mobile-nav');
  const themedSections = Array.from(document.querySelectorAll('[data-theme]'));
  if (!header || themedSections.length === 0) return;

  const updateHeaderTheme = () => {
    const probeY = header.offsetHeight * 0.55;
    let activeTheme = 'dark';

    for (const sec of themedSections) {
      const rect = sec.getBoundingClientRect();
      if (rect.top <= probeY && rect.bottom > probeY) {
        activeTheme = sec.getAttribute('data-theme') || 'dark';
        break;
      }
    }

    if (header.getAttribute('data-header-theme') !== activeTheme) {
      header.setAttribute('data-header-theme', activeTheme);
    }
    if (mobilePanel && mobilePanel.getAttribute('data-panel-theme') !== activeTheme) {
      mobilePanel.setAttribute('data-panel-theme', activeTheme);
    }
  };

  const observer = new IntersectionObserver(updateHeaderTheme, {
    rootMargin: '0px 0px -85% 0px',
    threshold: [0, 0.05, 0.25, 0.5, 1]
  });

  themedSections.forEach((sec) => observer.observe(sec));
  window.addEventListener('scroll', updateHeaderTheme, { passive: true });
  window.addEventListener('resize', updateHeaderTheme, { passive: true });
  updateHeaderTheme();
}

// 3. Мобильное меню
function initMobileMenu() {
  const toggle = document.querySelector('.menu-toggle');
  const panel = document.getElementById('mobile-nav');
  if (!toggle || !panel) return;

  const setOpen = (open) => {
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Закрыть меню' : 'Открыть меню');
    panel.classList.toggle('is-open', open);
  };

  toggle.addEventListener('click', () => {
    const isOpen = toggle.getAttribute('aria-expanded') === 'true';
    setOpen(!isOpen);
  });

  panel.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => setOpen(false));
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
      setOpen(false);
      toggle.focus();
    }
  });
}

// 4. Витрина 4 шагов практики (клик + клавиатура)
function initPracticeShowcase() {
  const stepButtons = Array.from(document.querySelectorAll('[data-step-trigger]'));
  const panels = Array.from(document.querySelectorAll('[data-step-panel]'));
  if (!stepButtons.length || !panels.length) return;

  const activateStep = (stepId) => {
    stepButtons.forEach((btn) => {
      const active = btn.getAttribute('data-step-trigger') === stepId;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    panels.forEach((panel) => {
      const active = panel.getAttribute('data-step-panel') === stepId;
      panel.classList.toggle('is-active', active);
      panel.hidden = !active;
    });
  };

  stepButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      activateStep(btn.getAttribute('data-step-trigger'));
    });
  });
}

// 5. Аккордеон FAQ (мышь и клавиатура)
function initFaqAccordion() {
  const items = Array.from(document.querySelectorAll('.faq-item'));
  items.forEach((item) => {
    const btn = item.querySelector('.faq-trigger');
    if (!btn) return;

    btn.addEventListener('click', () => {
      const isOpen = item.classList.contains('is-open');
      item.classList.toggle('is-open', !isOpen);
      btn.setAttribute('aria-expanded', String(!isOpen));
    });
  });
}

// 6. Уведомление Toast для ссылок-заглушек (Telegram и подвал) без скачка скролла
function initStubToasts() {
  const toast = document.getElementById('toast-notice');
  if (!toast) return;

  let hideTimer = null;
  const messages = {
    telegram: 'Запуск в\u00A0Telegram готовится — пока открывай практику в\u00A0MAX',
    legal: 'Раздел появится перед открытым запуском'
  };

  const showToast = (type) => {
    toast.textContent = messages[type] || messages.legal;
    toast.hidden = false;
    requestAnimationFrame(() => {
      toast.classList.add('is-visible');
    });

    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      toast.classList.remove('is-visible');
      setTimeout(() => {
        if (!toast.classList.contains('is-visible')) {
          toast.hidden = true;
        }
      }, 340);
    }, 3600);
  };

  document.querySelectorAll('a[data-toast]').forEach((link) => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      showToast(link.getAttribute('data-toast'));
    });
  });
}

// 7. Спокойное проявление секций и деликатный параллакс второго плана
function initCalmMotion() {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const revealEls = Array.from(document.querySelectorAll('[data-reveal]'));

  if (reduced) {
    revealEls.forEach((el) => el.classList.add('is-revealed'));
    return;
  }

  const revealObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-revealed');
          revealObserver.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.02, rootMargin: '0px' }
  );

  revealEls.forEach((el) => revealObserver.observe(el));

  const backPhone = document.querySelector('.hero-phone-back');
  if (backPhone) {
    const onScroll = () => {
      const y = Math.min(480, Math.max(0, window.scrollY));
      backPhone.style.setProperty('--parallax-y', `${(y * -0.045).toFixed(1)}px`);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
  }
}

applyTypographyHygiene(document.body);
initAdaptiveHeader();
initMobileMenu();
initPracticeShowcase();
initFaqAccordion();
initStubToasts();
initCalmMotion();
