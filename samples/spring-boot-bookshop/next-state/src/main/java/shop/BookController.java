package shop;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/** Reads and writes books over HTTP. */
@RestController
public class BookController {

    /** A book as a request sends it and as an answer shows it. */
    public record BookData(Long id, String title, String author, int priceCents, int stock, String language) {
    }

    private final Books books;

    public BookController(Books books) {
        this.books = books;
    }

    @GetMapping("/books/{id}")
    public BookData read(@PathVariable long id) {
        return books.findById(id).map(BookController::dataOf).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    @PostMapping("/books")
    @ResponseStatus(HttpStatus.CREATED)
    public BookData add(@RequestBody BookData book) {
        return dataOf(books.save(new Book(book.title(), book.author(), book.priceCents(), book.stock(), book.language())));
    }

    private static BookData dataOf(Book book) {
        return new BookData(book.getId(), book.getTitle(), book.getAuthor(), book.getPriceCents(), book.getStock(), book.getLanguage());
    }
}
