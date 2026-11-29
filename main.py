from pathlib import Path
from time import sleep

import requests
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, ValidationError


OPEN_LIBRARY_URL = "https://openlibrary.org"
OPEN_LIBRARY_FIELDS = "key,title,author_name,first_publish_year,cover_i"
OPEN_LIBRARY_TIMEOUT = (10, 18)
WEB_DIR = Path(__file__).resolve().parent / "web"

app = FastAPI(
    title="Книжный каталог",
    description="Поиск книг по названию и автору через Open Library.",
)
app.mount("/static", StaticFiles(directory=WEB_DIR), name="static")


@app.get("/", include_in_schema=False)
def catalog_page() -> FileResponse:
    return FileResponse(WEB_DIR / "index.html")


@app.get("/healthz", include_in_schema=False)
def health_check() -> dict[str, str]:
    return {"status": "ok"}


class OpenLibraryBook(BaseModel):
    key: str = Field(pattern=r"^(?:/works/)?OL[0-9]+W$")
    title: str
    author_name: list[str] | None = None
    first_publish_year: int | None = None
    cover_i: int | None = None


class OpenLibrarySearchResult(BaseModel):
    numFound: int
    docs: list[OpenLibraryBook]


class Book(BaseModel):
    id: str
    title: str
    authors: list[str]
    first_publish_year: int | None
    cover_url: str | None
    source_url: str


class BookSearchResult(BaseModel):
    query: str
    page: int
    limit: int
    total: int
    books: list[Book]


def to_book(item: OpenLibraryBook) -> Book:
    book_id = item.key.removeprefix("/works/")
    cover_url = None
    if item.cover_i is not None:
        cover_url = f"https://covers.openlibrary.org/b/id/{item.cover_i}-M.jpg"

    return Book(
        id=book_id,
        title=item.title,
        authors=item.author_name or [],
        first_publish_year=item.first_publish_year,
        cover_url=cover_url,
        source_url=f"{OPEN_LIBRARY_URL}/works/{book_id}",
    )


def fetch_open_library(query: str, page: int, limit: int) -> requests.Response:
    url = f"{OPEN_LIBRARY_URL}/search.json"
    params = {"q": query, "page": page, "limit": limit, "fields": OPEN_LIBRARY_FIELDS}
    headers = {"User-Agent": "StudyBookCatalog/1.0"}

    with requests.Session() as session:
        try:
            response = session.get(url, params=params, headers=headers, timeout=OPEN_LIBRARY_TIMEOUT)
        except (requests.Timeout, requests.ConnectionError):
            sleep(1)
            response = session.get(url, params=params, headers=headers, timeout=OPEN_LIBRARY_TIMEOUT)

        response.raise_for_status()
        return response


@app.get(
    "/api/books",
    response_model=BookSearchResult,
    summary="Найти книги",
    responses={
        502: {"description": "Open Library недоступна или вернула неожиданный ответ"},
        504: {"description": "Истекло время ожидания ответа Open Library"},
    },
)
def search_books(
    q: str = Query(
        min_length=1,
        max_length=120,
        pattern=r"\S",
        description="Название книги или имя автора",
    ),
    page: int = Query(default=1, ge=1, description="Номер страницы"),
    limit: int = Query(default=12, ge=1, le=30, description="Книг на странице"),
) -> BookSearchResult:
    query = q.strip()
    try:
        upstream = fetch_open_library(query, page, limit)
    except requests.Timeout as exc:
        raise HTTPException(504, "Open Library не ответил вовремя.") from exc
    except requests.RequestException as exc:
        raise HTTPException(502, "Не удалось получить данные из Open Library.") from exc

    try:
        result = OpenLibrarySearchResult.model_validate_json(upstream.content)
    except ValidationError as exc:
        raise HTTPException(502, "Open Library вернул неожиданный ответ.") from exc

    return BookSearchResult(
        query=query,
        page=page,
        limit=limit,
        total=result.numFound,
        books=[to_book(item) for item in result.docs],
    )
