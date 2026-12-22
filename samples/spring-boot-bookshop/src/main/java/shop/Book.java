package shop;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** A book of the shop. */
@Entity
@Table(name = "book")
public class Book {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "title", nullable = false, length = 200)
    private String title;

    @Column(name = "author", nullable = false, length = 200)
    private String author;

    @Column(name = "price_cents", nullable = false)
    private int priceCents;

    // New in 1.1.0 of the sample. The snippet in src/main/migace/migrations/ adds the column to a database of 1.0.0.
    @Column(name = "language", length = 2)
    private String language;

    protected Book() {
    }

    public Book(String title, String author, int priceCents, String language) {
        this.title = title;
        this.author = author;
        this.priceCents = priceCents;
        this.language = language;
    }

    public Long getId() {
        return id;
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

    public String getLanguage() {
        return language;
    }
}
