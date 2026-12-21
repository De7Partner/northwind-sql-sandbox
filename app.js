// SQL-пісочниця: виконує запити до трьох таблиць Northwind у SQLite просто в браузері.
// Перед кожним запуском база збирається наново з data.js, тому зіпсувати дані неможливо.
(function () {
  'use strict';

  var MAX_ROWS = 1000;            // більше рядків у таблиці результату не малюємо
  var STORE_KEY = 'sql-sandbox.query.v1';
  var EXAMPLE = [
    '-- Приклад. Замініть його своїм запитом і натисніть «Виконати».',
    'SELECT CategoryID, CategoryName',
    'FROM Categories',
    'ORDER BY CategoryID;',
  ].join('\n');

  var data = window.NORTHWIND;
  var SQL = null;
  var $ = function (id) { return document.getElementById(id); };
  var editor = $('query');
  var runButton = $('run');
  var statusLine = $('status');
  var resultsBox = $('results');

  // ---------- база ----------

  function createDb() {
    var db = new SQL.Database();
    data.tables.forEach(function (t) {
      db.run('CREATE TABLE ' + t.name + ' (' + t.columns.map(function (c) { return c[0] + ' ' + c[1]; }).join(', ') + ')');
      var insert = db.prepare('INSERT INTO ' + t.name + ' VALUES (' + t.columns.map(function () { return '?'; }).join(', ') + ')');
      t.rows.forEach(function (row) { insert.run(row); });
      insert.free();
    });
    db.run('PRAGMA query_only = ON');
    return db;
  }

  // Виконує всі запити з тексту по черзі. Повертає результати виконаних запитів і першу помилку, якщо вона була.
  function execute(text) {
    var db = createDb();
    var results = [];
    var error = null;
    var started = performance.now();
    try {
      var statements = db.iterateStatements(text);
      for (var step = statements.next(); !step.done; step = statements.next()) {
        var stmt = step.value;
        var columns = stmt.getColumnNames();
        var rows = [];
        while (stmt.step()) rows.push(stmt.get());
        results.push({ sql: stmt.getSQL(), columns: columns, rows: rows });
      }
    } catch (e) {
      error = String(e && e.message ? e.message : e);
    } finally {
      db.close();
    }
    return { results: results, error: error, ms: performance.now() - started };
  }

  // ---------- тексти ----------

  function plural(n, one, few, many) {
    var d = n % 10, h = n % 100;
    if (d === 1 && h !== 11) return one;
    if (d >= 2 && d <= 4 && (h < 12 || h > 14)) return few;
    return many;
  }
  function rowsText(n) { return n + ' ' + plural(n, 'рядок', 'рядки', 'рядків'); }
  function queriesText(n) { return n + ' ' + plural(n, 'запит', 'запити', 'запитів'); }

  function explain(message) {
    var m;
    if (/readonly database/i.test(message)) return 'Пісочниця лише читає дані: запити, що змінюють таблиці, вимкнено.';
    if ((m = message.match(/no such table: (\S+)/i))) return 'Немає таблиці ' + m[1] + '. Є таблиці Products, Categories і Suppliers.';
    if ((m = message.match(/no such column: (\S+)/i))) return 'Немає колонки ' + m[1] + '. Назви колонок є в переліку таблиць.';
    if ((m = message.match(/ambiguous column name: (\S+)/i))) return 'Колонка ' + m[1] + ' є в кількох таблицях. Вкажіть таблицю перед назвою колонки.';
    if ((m = message.match(/near "([^"]*)": syntax error/i))) return 'Синтаксична помилка біля «' + m[1] + '».';
    if (/incomplete input/i.test(message)) return 'Запит обривається: перевірте дужки й лапки.';
    return 'SQLite не зміг виконати запит.';
  }

  // Перший змістовний рядок запиту для підпису над результатом.
  function firstLine(sql) {
    var lines = sql.replace(/\/\*[\s\S]*?\*\//g, ' ').split(/\r?\n/)
      .map(function (l) { return l.replace(/--.*$/, '').trim(); })
      .filter(Boolean);
    return lines.join(' ').replace(/\s+/g, ' ');
  }

  // ---------- відображення ----------

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function cellText(value) {
    if (value === null) return 'NULL';
    if (value instanceof Uint8Array) return '[' + value.length + ' байтів]';
    return String(value);
  }

  function renderGrid(columns, rows) {
    var scroll = el('div', 'result__scroll');
    var table = el('table', 'grid');
    var head = el('tr');
    head.appendChild(el('th', 'rownum', '#'));
    columns.forEach(function (name, i) {
      var th = el('th', null, name);
      if (rows.length && typeof rows[0][i] === 'number') th.className = 'num';
      head.appendChild(th);
    });
    head.appendChild(el('th', 'fill'));   // порожня колонка забирає зайву ширину, щоб справжні стояли поруч
    var thead = el('thead');
    thead.appendChild(head);
    table.appendChild(thead);
    var body = el('tbody');
    rows.slice(0, MAX_ROWS).forEach(function (row, r) {
      var tr = el('tr');
      tr.appendChild(el('td', 'rownum', String(r + 1)));
      row.forEach(function (value) {
        var td = el('td', null, cellText(value));
        if (value === null) td.className = 'null';
        else if (typeof value === 'number') td.className = 'num';
        tr.appendChild(td);
      });
      tr.appendChild(el('td', 'fill'));
      body.appendChild(tr);
    });
    table.appendChild(body);
    scroll.appendChild(table);
    return scroll;
  }

  function renderResult(title, sql, result) {
    var box = el('article', 'result');
    var head = el('div', 'result__head');
    head.appendChild(el('span', 'result__title', title));
    if (sql) {
      var line = el('span', 'result__sql', sql);
      line.title = sql;
      head.appendChild(line);
    }
    if (result.columns.length) head.appendChild(el('span', 'count', 'Рядків: ' + result.rows.length));
    box.appendChild(head);
    if (!result.columns.length) {
      box.appendChild(el('p', 'result__note', 'Запит виконано. Рядків він не повертає.'));
    } else if (!result.rows.length) {
      box.appendChild(renderGrid(result.columns, []));
      box.appendChild(el('p', 'result__note', 'Жоден рядок не підійшов під умови запиту.'));
    } else {
      box.appendChild(renderGrid(result.columns, result.rows));
      if (result.rows.length > MAX_ROWS) {
        box.appendChild(el('p', 'result__note', 'Показано перші ' + MAX_ROWS + ' із ' + result.rows.length + ' рядків.'));
      }
    }
    return box;
  }

  function renderError(title, message) {
    var box = el('article', 'result result--error');
    var head = el('div', 'result__head');
    head.appendChild(el('span', 'result__title', title));
    box.appendChild(head);
    var note = el('div', 'result__note');
    note.appendChild(el('p', null, explain(message)));
    var raw = el('p');
    raw.appendChild(document.createTextNode('Повідомлення SQLite: '));
    raw.appendChild(el('code', null, message));
    note.appendChild(raw);
    box.appendChild(note);
    return box;
  }

  function setStatus(text, isError) {
    statusLine.textContent = text;
    statusLine.className = isError ? 'status status--error' : 'status';
  }

  function show(outcome, singleTitle) {
    resultsBox.textContent = '';
    var many = outcome.results.length + (outcome.error ? 1 : 0) > 1;
    outcome.results.forEach(function (result, i) {
      var title = singleTitle || (many ? 'Запит ' + (i + 1) : 'Результат запиту');
      resultsBox.appendChild(renderResult(title, singleTitle ? '' : firstLine(result.sql), result));
    });
    if (outcome.error) {
      var where = many ? 'Помилка в запиті ' + (outcome.results.length + 1) : 'Помилка в запиті';
      resultsBox.appendChild(renderError(where, outcome.error));
    }
  }

  // ---------- дії ----------

  function runQuery() {
    if (!SQL) return;
    var text = editor.value;
    if (!firstLine(text)) {
      resultsBox.textContent = '';
      setStatus('Поле запиту порожнє. Напишіть запит SELECT.', true);
      return;
    }
    var outcome = execute(text);
    show(outcome, '');
    var total = outcome.results.reduce(function (sum, r) { return sum + r.rows.length; }, 0);
    var time = outcome.ms < 1 ? 'менше 1 мс' : Math.round(outcome.ms) + ' мс';
    if (outcome.error) {
      setStatus(outcome.results.length
        ? 'Виконано ' + queriesText(outcome.results.length) + ', далі помилка.'
        : 'Запит не виконано: у ньому помилка.', true);
    } else {
      setStatus('Виконано ' + queriesText(outcome.results.length) + ': ' + rowsText(total) + ', ' + time + '.', false);
    }
  }

  function previewTable(name) {
    if (!SQL) return;
    var outcome = execute('SELECT * FROM ' + name);
    show(outcome, 'Таблиця ' + name);
    setStatus('Показано таблицю ' + name + ': ' + rowsText(outcome.results[0].rows.length) + '. Запит у редакторі не змінено.', false);
    resultsBox.scrollIntoView({ block: 'nearest' });
  }

  function renderSchema() {
    var box = $('tables');
    data.tables.forEach(function (t) {
      var card = el('section', 'table-card');
      var head = el('div', 'table-card__head');
      head.appendChild(el('h3', 'table-card__name', t.name));
      head.appendChild(el('span', 'table-card__meta', t.title + ' · ' + t.rows.length));
      card.appendChild(head);
      var list = el('ul', 'columns');
      t.columns.forEach(function (c) {
        var li = el('li');
        li.appendChild(el('span', null, c[0]));
        li.appendChild(el('span', 'type', c[1].split(' ')[0]));
        list.appendChild(li);
      });
      card.appendChild(list);
      var button = el('button', 'btn btn--small', 'Показати рядки');
      button.type = 'button';
      button.id = 'show-' + t.name.toLowerCase();
      button.addEventListener('click', function () { previewTable(t.name); });
      card.appendChild(button);
      box.appendChild(card);
    });
    var counts = data.tables.map(function (t) { return t.rows.length; });
    $('foot-data').textContent = 'Дані: навчальна база Northwind — ' + counts[0] + ' товарів, ' + counts[1] +
      ' категорій, ' + counts[2] + ' постачальників. Знімок від ' + data.generated.split('-').reverse().join('.') + '.';
  }

  function saveQuery() {
    try { localStorage.setItem(STORE_KEY, editor.value); } catch (e) { /* сховище недоступне — працюємо без нього */ }
  }

  function loadQuery() {
    try { return localStorage.getItem(STORE_KEY); } catch (e) { return null; }
  }

  // ---------- запуск ----------

  function start(saved) {
    var stored = saved && typeof saved.query === 'string' ? saved.query : loadQuery();
    editor.value = stored !== null && stored !== '' ? stored : EXAMPLE;
    renderSchema();

    editor.addEventListener('input', saveQuery);
    editor.addEventListener('keydown', function (event) {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); runQuery(); }
    });
    runButton.addEventListener('click', runQuery);
    $('clear').addEventListener('click', function () {
      editor.value = '';
      saveQuery();
      resultsBox.textContent = '';
      setStatus('Поле очищено.', false);
      editor.focus();
    });

    window.initSqlJs().then(function (engine) {
      SQL = engine;
      var probe = new SQL.Database();
      var version = probe.exec('SELECT sqlite_version()')[0].values[0][0];
      probe.close();
      $('engine').textContent = 'SQLite ' + version;
      runButton.disabled = false;
      runQuery();
    }).catch(function (e) {
      setStatus('Не вдалося запустити SQLite. Перезавантажте сторінку. (' + (e && e.message ? e.message : e) + ')', true);
    });
  }

  // Якщо сторінку опубліковано як артефакт, текст запиту переживає оновлення версії.
  var hot = window.claude && window.claude.hot;
  if (hot && hot.snapshot) hot.snapshot(function () { return { query: editor.value }; });
  if (hot && hot.ready) hot.ready(function (saved) { start(saved || {}); });
  else start((hot && hot.data) || {});
})();
