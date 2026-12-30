package shop;

import jakarta.persistence.CheckConstraint;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.ForeignKey;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import java.time.LocalDateTime;

/** What a customer says about a book. */
@Entity
@Table(name = "review")
public class Review extends Keyed {

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "book_id", nullable = false, foreignKey = @ForeignKey(name = "fk_review_book"))
    private Book book;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "customer_id", nullable = false, foreignKey = @ForeignKey(name = "fk_review_customer"))
    private Customer customer;

    @Column(name = "stars", nullable = false, check = @CheckConstraint(constraint = "stars between 1 and 5"))
    private int stars;

    @Column(name = "review_text", length = 2000)
    private String text;

    @Column(name = "created_at", nullable = false, columnDefinition = TIMESTAMP)
    private LocalDateTime createdAt;

    protected Review() {
    }

    public Review(Book book, Customer customer, int stars, String text) {
        this.book = book;
        this.customer = customer;
        this.stars = stars;
        this.text = text;
        this.createdAt = now();
    }

    public Book getBook() {
        return book;
    }

    public Customer getCustomer() {
        return customer;
    }

    public int getStars() {
        return stars;
    }

    public String getText() {
        return text;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }
}
