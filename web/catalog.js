const form = document.querySelector("#search-form");
const input = document.querySelector("#search-input");
const results = document.querySelector("#results");
const status = document.querySelector("#search-status");
const grid = document.querySelector("#book-grid");
const error = document.querySelector("#search-error");
const pagination = document.querySelector("#pagination");
const previous = document.querySelector("#previous-page");
const next = document.querySelector("#next-page");
const pageNumber = document.querySelector("#page-number");
const pageSize = 12;
const numberFormat = new Intl.NumberFormat("ru-RU");
let activeRequest;

function currentSearch() {
  const params = new URLSearchParams(location.search);
  const page = Number(params.get("page"));
  return {
    query: (params.get("q") || "").trim().slice(0, 120),
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
  };
}

function selectSearch(query, page = 1) {
  const params = new URLSearchParams({ q: query });
  if (page > 1) params.set("page", page);
  const url = `/?${params}`;
  if (location.pathname + location.search !== url) history.pushState(null, "", url);
  renderSearch();
}

function bookCard(book) {
  const card = document.createElement("article");
  card.className = "book-card";
  const cover = document.createElement("div");
  cover.className = "cover-frame";
  const icon = document.createElement("span");
  icon.className = "book-mark";
  icon.setAttribute("aria-hidden", "true");
  cover.append(icon);

  if (book.cover_url) {
    const image = document.createElement("img");
    const url = new URL(book.cover_url);
    url.searchParams.set("default", "false");
    image.alt = "";
    image.loading = "lazy";
    image.addEventListener("error", () => image.remove(), { once: true });
    image.src = url.href;
    cover.append(image);
  }

  const content = document.createElement("div");
  content.className = "card-content";
  const heading = document.createElement("h3");
  const link = document.createElement("a");
  link.href = book.source_url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = book.title;
  heading.append(link);
  content.append(heading);

  if (book.authors.length) {
    const authors = document.createElement("p");
    authors.className = "card-authors";
    authors.textContent = book.authors.join(", ");
    content.append(authors);
  }
  if (book.first_publish_year !== null) {
    const year = document.createElement("p");
    year.className = "card-year";
    year.textContent = book.first_publish_year;
    content.append(year);
  }

  card.append(cover, content);
  return card;
}

async function renderSearch() {
  activeRequest?.abort();
  const { query, page } = currentSearch();
  input.value = query;
  results.hidden = !query;
  grid.replaceChildren();
  error.hidden = true;
  pagination.hidden = true;
  if (!query) return;

  const request = new AbortController();
  activeRequest = request;
  status.textContent = "Ищем книги…";
  grid.setAttribute("aria-busy", "true");
  try {
    const params = new URLSearchParams({ q: query, page, limit: pageSize });
    const response = await fetch(`/api/books?${params}`, { signal: request.signal });
    if (!response.ok) {
      const failure = await response.json().catch(() => null);
      const message = typeof failure?.detail === "string" ? failure.detail : "Не удалось загрузить книги.";
      throw new Error(message);
    }
    const data = await response.json();
    if (request.signal.aborted) return;

    grid.replaceChildren(...data.books.map(bookCard));
    status.textContent = data.books.length
      ? `Совпадений по запросу «${query}» — ${numberFormat.format(data.total)}`
      : `Книги по запросу «${query}» не найдены${page > 1 ? " на этой странице" : ""}.`;

    const hasNext = data.books.length > 0 && page * data.limit < data.total;
    if (page > 1 || hasNext) {
      previous.disabled = page === 1;
      next.disabled = !hasNext;
      pageNumber.textContent = `Страница ${page}`;
      pagination.hidden = false;
    }
  } catch (failure) {
    if (request.signal.aborted) return;
    status.textContent = failure instanceof TypeError ? "Не удалось связаться с сервером каталога." : failure.message;
    error.hidden = false;
  } finally {
    if (!request.signal.aborted) grid.setAttribute("aria-busy", "false");
  }
}

input.addEventListener("input", () => input.setCustomValidity(""));
form.addEventListener("submit", (event) => {
  event.preventDefault();
  const query = input.value.trim();
  if (!query) {
    input.setCustomValidity("Введите название книги или имя автора.");
    input.reportValidity();
    return;
  }
  selectSearch(query);
});

for (const button of document.querySelectorAll("[data-query]")) {
  button.addEventListener("click", () => {
    input.setCustomValidity("");
    selectSearch(button.dataset.query);
  });
}

previous.addEventListener("click", () => {
  const { query, page } = currentSearch();
  if (page > 1) selectSearch(query, page - 1);
});
next.addEventListener("click", () => {
  const { query, page } = currentSearch();
  selectSearch(query, page + 1);
});
document.querySelector("#retry-button").addEventListener("click", renderSearch);
window.addEventListener("popstate", renderSearch);
renderSearch();
