package shop;

import jakarta.persistence.CheckConstraint;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;

/** A book of the shop. */
@Entity
@Table(name = "book", check = @CheckConstraint(name = "ck_book_price", constraint = "price_cents >= 0"))
public class Book extends Keyed {

    @Column(name = "title", nullable = false, length = 200)
    private String title;

    @Column(name = "author", nullable = false, length = 200)
    private String author;

    @Column(name = "price_cents", nullable = false)
    private int priceCents;

    @Column(name = "stock", nullable = false)
    private int stock;

    // New in the next state of the sample. The snippet in src/main/migace/migrations/ adds the column to a database of the state before.
    @Column(name = "language", length = 2)
    private String language;

    protected Book() {
    }

    public Book(String title, String author, int priceCents, int stock, String language) {
        this.title = title;
        this.author = author;
        this.priceCents = priceCents;
        this.stock = stock;
        this.language = language;
    }

    public String getTitle() {
        return title;
    }

    public String getAuthor() {
        return author;
    }

    public int getPriceCents() {
        return priceCents;
    }

    public int getStock() {
        return stock;
    }

    public String getLanguage() {
        return language;
    }
}
