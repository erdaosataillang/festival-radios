export const deskColumns = 12;
export const deskRows = 16;
const minColumns = 3;
const minRows = 2;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const integer = (value, fallback) => Number.isInteger(value) ? value : fallback;

export function placeLegacyPanes(panes) {
  const single = panes.length === 1;
  const occupied = new Set();
  let x = 0, y = 0, bottom = 0;
  const placed = panes.map(pane => {
    const cols = clamp(integer(pane.cols, pane.wide || single ? 12 : 6), minColumns, deskColumns);
    const rows = clamp(integer(pane.rows, single ? 8 : 4), minRows, deskRows);
    function fits() {
      if (x + cols > deskColumns) return false;
      for (let row = y; row < y + rows; row++) {
        for (let col = x; col < x + cols; col++) {
          if (occupied.has(row * deskColumns + col)) return false;
        }
      }
      return true;
    }
    while (!fits()) {
      x++;
      if (x >= deskColumns) { x = 0; y++; }
    }
    for (let row = y; row < y + rows; row++) {
      for (let col = x; col < x + cols; col++) occupied.add(row * deskColumns + col);
    }
    const item = {...pane, x, y, cols, rows};
    bottom = Math.max(bottom, y + rows);
    return item;
  });
  return placed.map(pane => {
    const y = Math.min(deskRows - minRows, Math.round(pane.y * deskRows / bottom));
    const end = Math.round((pane.y + pane.rows) * deskRows / bottom);
    return {...pane, y, rows: Math.max(minRows, end - y)};
  });
}

export function fitPane(pane) {
  const cols = clamp(integer(pane.cols, 6), minColumns, deskColumns);
  const rows = clamp(integer(pane.rows, 8), minRows, deskRows);
  return {...pane, cols, rows, wide: cols === deskColumns,
    x: clamp(integer(pane.x, 0), 0, deskColumns - cols),
    y: clamp(integer(pane.y, 0), 0, deskRows - rows)};
}

export function newPane(id, count) {
  return fitPane(count === 0
    ? {id, x: 0, y: 0, cols: deskColumns, rows: deskRows}
    : {id, x: 1 + count % 5, y: 1 + count % 5, cols: 6, rows: 8});
}

export function adjustPane(pane, action, dx, dy) {
  if (action === "move") return fitPane({...pane, x: pane.x + dx, y: pane.y + dy});
  if (action === "start") {
    const x = clamp(pane.x + dx, 0, pane.x + pane.cols - minColumns);
    const y = clamp(pane.y + dy, 0, pane.y + pane.rows - minRows);
    return fitPane({...pane, x, y, cols: pane.x + pane.cols - x, rows: pane.y + pane.rows - y});
  }
  return fitPane({...pane,
    cols: clamp(pane.cols + dx, minColumns, deskColumns - pane.x),
    rows: clamp(pane.rows + dy, minRows, deskRows - pane.y)});
}
