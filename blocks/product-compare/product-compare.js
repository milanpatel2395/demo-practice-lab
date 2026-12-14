import { search } from '@dropins/storefront-product-discovery/api.js';
import { Image, PriceRange, provider as UI } from '@dropins/tools/components.js';
import { readBlockConfig } from '../../scripts/aem.js';

import '../../scripts/initializers/search.js';

const MAX_COMPARE_SKUS = 3;
// Scoped events: PLP must not sync compare SKU search to the page URL.
const PRODUCT_COMPARE_SEARCH_SCOPE = 'product-compare';

/**
 * @param {string} raw
 * @returns {string[]}
 */
function parseCommaList(raw) {
  if (!raw || typeof raw !== 'string') {
    return [];
  }
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/**
 * @param {import('@dropins/storefront-product-discovery/data/models/product').Product} product
 * @param {string} attributeName
 * @returns {string}
 */
function getProductAttributeValue(product, attributeName) {
  const normalized = attributeName.toLowerCase();
  const attr = product.attributes?.find(
    (entry) => entry.name?.toLowerCase() === normalized
      || entry.label?.toLowerCase() === normalized,
  );
  if (!attr) {
    return '—';
  }
  const value = attr.value ?? attr.label;
  if (value === undefined || value === null || value === '') {
    return '—';
  }
  if (Array.isArray(value)) {
    return value.join(', ');
  }
  if (typeof value === 'object') {
    return JSON.stringify(value);
  }
  return String(value);
}

/**
 * @param {import('@dropins/storefront-product-discovery/data/models/product').Product} product
 * @returns {{ currency: string, value: number } | null}
 */
function getProductPriceAmount(product) {
  const amount = product.price?.final?.amount ?? product.price?.regular?.amount;
  if (!amount || amount.value == null) {
    return null;
  }
  return { currency: amount.currency, value: amount.value };
}

/**
 * @param {HTMLElement} cell
 * @param {import('@dropins/storefront-product-discovery/data/models/product').Product} product
 */
async function renderImageCell(cell, product) {
  const imageUrl = product.images?.[0]?.url;
  if (!imageUrl) {
    cell.textContent = 'No image';
    return;
  }
  await UI.render(Image, {
    src: imageUrl,
    alt: product.name || product.sku,
    params: { width: 300 },
  })(cell);
}

/**
 * @param {HTMLElement} cell
 * @param {import('@dropins/storefront-product-discovery/data/models/product').Product} product
 */
async function renderPriceCell(cell, product) {
  const price = getProductPriceAmount(product);
  if (!price) {
    cell.textContent = 'Price unavailable';
    return;
  }
  await UI.render(PriceRange, {
    currency: price.currency,
    minimumAmount: price.value,
    maximumAmount: price.value,
  })(cell);
}

/**
 * @param {HTMLElement} cell
 * @param {string} sku
 * @param {string} rowKey
 */
function renderNotFoundCell(cell, sku, rowKey) {
  cell.classList.add('product-compare__not-found');
  if (rowKey === 'image') {
    cell.textContent = 'Product not found';
  } else if (rowKey === 'name') {
    cell.textContent = sku;
  } else {
    cell.textContent = '—';
  }
}

export default async function decorate(block) {
  const config = readBlockConfig(block);
  const authoredSkus = parseCommaList(config.skus);
  const attributeNames = parseCommaList(config.attributes);
  const compareParam = new URL(window.location.href).searchParams.get('compare');
  const skusFromUrl = parseCommaList(compareParam);
  const useShopperSelection = skusFromUrl.length > 0;
  const sourceSkus = useShopperSelection ? skusFromUrl : authoredSkus;

  if (!useShopperSelection && authoredSkus.length > MAX_COMPARE_SKUS) {
    console.warn(
      `product-compare: authored ${authoredSkus.length} SKUs; only the first ${MAX_COMPARE_SKUS} will be used.`,
    );
  }

  if (useShopperSelection && skusFromUrl.length > MAX_COMPARE_SKUS) {
    console.warn(
      `product-compare: compare URL has ${skusFromUrl.length} SKUs; only the first ${MAX_COMPARE_SKUS} will be used.`,
    );
  }

  const skus = sourceSkus.slice(0, MAX_COMPARE_SKUS);

  block.textContent = '';
  delete block.dataset.missingSkus;

  const container = document.createElement('div');
  container.className = 'product-compare__table-wrapper';

  if (skus.length === 0) {
    const empty = document.createElement('p');
    empty.textContent = '(no SKUs configured)';
    container.append(empty);
    block.append(container);
    return;
  }

  const rowDefs = [
    { key: 'image', label: 'Image' },
    { key: 'name', label: 'Name' },
    { key: 'price', label: 'Price' },
    ...attributeNames.map((name) => ({
      key: `attr:${name}`,
      label: name,
      attributeName: name,
    })),
  ];

  try {
    const { items = [] } = await search({
      filter: [{ attribute: 'sku', in: skus }],
      pageSize: skus.length,
    }, { scope: PRODUCT_COMPARE_SEARCH_SCOPE });

    const itemsBySku = new Map(
      items.map((item) => [item.sku?.toUpperCase(), item]),
    );
    const missingSkus = skus.filter((sku) => !itemsBySku.has(sku.toUpperCase()));

    if (missingSkus.length > 0) {
      block.dataset.missingSkus = missingSkus.join(',');
    }

    const table = document.createElement('table');
    table.className = 'product-compare__table';

    const thead = document.createElement('thead');
    const headerRow = document.createElement('tr');
    const cornerHeader = document.createElement('th');
    cornerHeader.scope = 'col';
    headerRow.append(cornerHeader);

    skus.forEach((sku) => {
      const columnHeader = document.createElement('th');
      columnHeader.scope = 'col';
      columnHeader.textContent = sku;
      headerRow.append(columnHeader);
    });
    thead.append(headerRow);
    table.append(thead);

    const tbody = document.createElement('tbody');
    const renderTasks = [];

    rowDefs.forEach((rowDef) => {
      const row = document.createElement('tr');
      const rowHeader = document.createElement('th');
      rowHeader.scope = 'row';
      rowHeader.textContent = rowDef.label;
      row.append(rowHeader);

      skus.forEach((sku) => {
        const cell = document.createElement('td');
        const product = itemsBySku.get(sku.toUpperCase());

        if (!product) {
          renderNotFoundCell(cell, sku, rowDef.key);
        } else if (rowDef.key === 'image') {
          renderTasks.push(renderImageCell(cell, product));
        } else if (rowDef.key === 'name') {
          cell.textContent = product.name || product.sku;
        } else if (rowDef.key === 'price') {
          renderTasks.push(renderPriceCell(cell, product));
        } else if (rowDef.attributeName) {
          cell.textContent = getProductAttributeValue(product, rowDef.attributeName);
        }

        row.append(cell);
      });

      tbody.append(row);
    });

    table.append(tbody);
    container.append(table);
    block.append(container);

    await Promise.all(renderTasks);
  } catch (error) {
    console.error('product-compare: search failed', error);
    const err = document.createElement('p');
    err.textContent = 'Unable to load products for comparison.';
    container.append(err);
    block.append(container);
  }
}
