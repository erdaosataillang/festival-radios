export function fitButtonTracks(count, width, height, preferredWidth, preferredHeight, gap) {
  const preferredColumns = Math.max(1, Math.min(count, Math.floor((width + gap) / (preferredWidth + gap))));
  let best;
  for (let columns = preferredColumns; columns <= count; columns++) {
    const rows = Math.ceil(count / columns);
    const columnGap = Math.min(gap, width / columns / 4);
    const rowGap = Math.min(gap, height / rows / 4);
    const cellWidth = (width - (columns - 1) * columnGap) / columns;
    const cellHeight = (height - (rows - 1) * rowGap) / rows;
    const scale = Math.min(1, cellWidth / preferredWidth, cellHeight / preferredHeight);
    if (!best || scale > best.scale) {
      best = {columns, rows, columnGap, rowGap, height: Math.min(preferredHeight, cellHeight), scale};
    }
    if (scale === 1 || (best && cellWidth / preferredWidth < best.scale)) break;
  }
  return best;
}

const sizes = {small: [68, 36], medium: [104, 55], large: [152, 76]};

export function observeButtonGrid(grid, sizeSource, defaultSize) {
  function fit() {
    const count = grid.childElementCount;
    if (!count || !grid.clientWidth || !grid.clientHeight) return;
    const size = sizes[sizeSource.dataset.buttonSize] ?? defaultSize;
    if (!size) {
      delete grid.dataset.fitted;
      return;
    }
    const css = getComputedStyle(grid);
    const width = grid.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
    const height = grid.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom);
    if (width <= 0 || height <= 0) return;
    const tracks = fitButtonTracks(count, width, height, ...size, 4);
    grid.style.setProperty('--fit-columns', tracks.columns);
    grid.style.setProperty('--fit-rows', tracks.rows);
    grid.style.setProperty('--fit-height', tracks.height + 'px');
    grid.style.setProperty('--fit-column-gap', tracks.columnGap + 'px');
    grid.style.setProperty('--fit-row-gap', tracks.rowGap + 'px');
    grid.dataset.fitted = '';
  }
  new ResizeObserver(fit).observe(grid);
  const changes = new MutationObserver(fit);
  changes.observe(grid, {childList: true});
  changes.observe(sizeSource, {attributes: true, attributeFilter: ['data-button-size']});
  fit();
}
