package shop;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.ForeignKey;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import java.time.LocalDate;
import java.time.LocalDateTime;

/** An order of a customer. A trigger of the database keeps its total at the sum of its items. */
@Entity
@Table(name = "orders")
public class Order extends Keyed {

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "customer_id", nullable = false, foreignKey = @ForeignKey(name = "orders_customer_id_fkey"))
    private Customer customer;

    // The status as a text, from the time before the table order_status. It is still written.
    @Column(name = "status", nullable = false, length = 20)
    private String status;

    @Column(name = "created_at", nullable = false, columnDefinition = TIMESTAMP)
    private LocalDateTime createdAt;

    // The trigger writes it. Hibernate sends it with a new order and never again.
    @Column(name = "total_cents", nullable = false, updatable = false)
    private long totalCents;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "status_id", nullable = false, foreignKey = @ForeignKey(name = "fk_orders_status"))
    private OrderStatus orderStatus;

    @Column(name = "ship_by")
    private LocalDate shipBy;

    protected Order() {
    }

    public Order(Customer customer, OrderStatus orderStatus, LocalDate shipBy) {
        this.customer = customer;
        this.status = orderStatus.getCode();
        this.createdAt = now();
        this.orderStatus = orderStatus;
        this.shipBy = shipBy;
    }

    public Customer getCustomer() {
        return customer;
    }

    public OrderStatus getOrderStatus() {
        return orderStatus;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public long getTotalCents() {
        return totalCents;
    }

    public LocalDate getShipBy() {
        return shipBy;
    }
}
