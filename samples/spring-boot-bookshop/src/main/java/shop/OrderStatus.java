package shop;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

/** A status that an order can have. The shop gives the rows their keys itself: a new database has five from its first day. */
@Entity
@Table(name = "order_status", uniqueConstraints = @UniqueConstraint(name = "uq_order_status_code", columnNames = "code"))
public class OrderStatus {

    @Id
    private Long id;

    @Column(name = "code", nullable = false, length = 20)
    private String code;

    @Column(name = "label", nullable = false, length = 50)
    private String label;

    protected OrderStatus() {
    }

    public OrderStatus(Long id, String code, String label) {
        this.id = id;
        this.code = code;
        this.label = label;
    }

    public Long getId() {
        return id;
    }

    public String getCode() {
        return code;
    }

    public String getLabel() {
        return label;
    }
}
