import { events } from '@dropins/tools/event-bus.js';
import { readBlockConfig } from '../../scripts/aem.js';

const MAX_COMPARE_PRODUCTS = 3;

/**
 * @param {string} raw
 * @returns {string[]}
 */
function parseSkuList(raw) {
  if (!raw || typeof raw !== 'string') {
    return [];
  }
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/**
 * @param {string} path
 * @returns {string}
 */
function normalizeComparePath(path) {
  const trimmed = (path || '').trim();
  if (!trimmed) {
    return '';
  }
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

export default function decorate(block) {
  const config = readBlockConfig(block);
  const comparePagePath = normalizeComparePath(config['compare-page']);

  if (!comparePagePath) {
    console.warn(
      'product-compare-bar: Compare Page path is missing or blank; Compare button will not be rendered.',
    );
  }

  /** @type {{ sku: string, name: string, image: string }[]} */
  const selectedProducts = [];

  const syncCompareParamToUrl = () => {
    const url = new URL(window.location.href);
    const skus = selectedProducts.map((entry) => entry.sku);
    if (skus.length === 0) {
      url.searchParams.delete('compare');
    } else {
      url.searchParams.set('compare', skus.join(','));
    }
    window.history.replaceState({}, '', url);
  };

  const buildComparePageHref = (skus) => {
    const target = new URL(comparePagePath, window.location.origin);
    if (skus.length > 0) {
      target.searchParams.set('compare', skus.join(','));
    } else {
      target.searchParams.delete('compare');
    }
    return `${target.pathname}${target.search}`;
  };

  const seenSkus = new Set();
  parseSkuList(new URL(window.location.href).searchParams.get('compare')).forEach((sku) => {
    if (seenSkus.has(sku) || selectedProducts.length >= MAX_COMPARE_PRODUCTS) {
      return;
    }
    seenSkus.add(sku);
    selectedProducts.push({
      sku,
      name: sku,
      image: '',
    });
  });

  const renderBar = () => {
    syncCompareParamToUrl();

    block.textContent = '';
    block.classList.toggle('product-compare-bar--empty', selectedProducts.length === 0);

    if (selectedProducts.length === 0) {
      return;
    }

    const inner = document.createElement('div');
    inner.className = 'product-compare-bar__inner';

    const list = document.createElement('ul');
    list.className = 'product-compare-bar__list';

    selectedProducts.forEach((product) => {
      const item = document.createElement('li');
      item.className = 'product-compare-bar__item';

      if (product.image) {
        const thumb = document.createElement('img');
        thumb.className = 'product-compare-bar__thumb';
        thumb.src = product.image;
        thumb.alt = '';
        thumb.width = 48;
        thumb.height = 48;
        item.append(thumb);
      }

      const name = document.createElement('span');
      name.className = 'product-compare-bar__name';
      name.textContent = product.name;
      item.append(name);

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'product-compare-bar__remove';
      removeBtn.setAttribute('aria-label', `Remove ${product.name} from compare`);
      removeBtn.textContent = '×';
      removeBtn.addEventListener('click', () => {
        const index = selectedProducts.findIndex((entry) => entry.sku === product.sku);
        if (index !== -1) {
          selectedProducts.splice(index, 1);
          renderBar();
        }
      });
      item.append(removeBtn);

      list.append(item);
    });

    inner.append(list);

    const actions = document.createElement('div');
    actions.className = 'product-compare-bar__actions';

    if (comparePagePath) {
      const skus = selectedProducts.map((entry) => entry.sku);
      const compareLink = document.createElement('a');
      compareLink.className = 'product-compare-bar__compare button primary';
      compareLink.href = buildComparePageHref(skus);
      compareLink.textContent = `Compare (${selectedProducts.length})`;
      actions.append(compareLink);
    }

    inner.append(actions);
    block.append(inner);
  };

  renderBar();

  events.on('compare/products', (product) => {
    if (!product?.sku) {
      return;
    }

    const existing = selectedProducts.find((entry) => entry.sku === product.sku);
    if (existing) {
      existing.name = product.name || existing.name;
      existing.image = product.image || existing.image;
      renderBar();
      return;
    }

    if (selectedProducts.length >= MAX_COMPARE_PRODUCTS) {
      return;
    }

    selectedProducts.push({
      sku: product.sku,
      name: product.name || product.sku,
      image: product.image || '',
    });
    renderBar();
  });
}
