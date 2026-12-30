package shop;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import java.time.LocalDateTime;

/** A customer of the shop. */
@Entity
@Table(name = "customer")
public class Customer extends Keyed {

    @Column(name = "name", nullable = false, length = 100)
    private String name;

    @Column(name = "email", length = 255)
    private String email;

    @Column(name = "created_at", nullable = false, columnDefinition = TIMESTAMP)
    private LocalDateTime createdAt;

    @Column(name = "loyalty_level", nullable = false, length = 10)
    private String loyaltyLevel;

    protected Customer() {
    }

    public Customer(String name, String email, String loyaltyLevel) {
        this.name = name;
        this.email = email;
        this.createdAt = now();
        this.loyaltyLevel = loyaltyLevel;
    }

    public String getName() {
        return name;
    }

    public String getEmail() {
        return email;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public String getLoyaltyLevel() {
        return loyaltyLevel;
    }
}
