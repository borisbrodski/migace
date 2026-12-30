package shop;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Optional;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * Reads and writes the other tables of the shop over HTTP: one address to read a row by its key and one to add a
 * row, for each table. A row names another row by its key.
 */
@RestController
@Transactional
public class ShopController {

    public record CustomerData(Long id, String name, String email, LocalDateTime createdAt, String loyaltyLevel) {
    }

    public record OrderStatusData(Long id, String code, String label) {
    }

    /** An order. A request that adds one leaves out the time and the total: the shop sets the one and the database the other. */
    public record OrderData(Long id, Long customerId, Long statusId, LocalDateTime createdAt, Long totalCents, LocalDate shipBy) {
    }

    /** An item of an order. A request that adds one leaves out the price: it is the price of the book now. */
    public record OrderItemData(Long id, Long orderId, Long bookId, int quantity, Integer priceCents) {
    }

    public record ReviewData(Long id, Long bookId, Long customerId, int stars, String text, LocalDateTime createdAt) {
    }

    private final Customers customers;
    private final Books books;
    private final OrderStatuses statuses;
    private final Orders orders;
    private final OrderItems items;
    private final Reviews reviews;

    public ShopController(Customers customers, Books books, OrderStatuses statuses, Orders orders, OrderItems items, Reviews reviews) {
        this.customers = customers;
        this.books = books;
        this.statuses = statuses;
        this.orders = orders;
        this.items = items;
        this.reviews = reviews;
    }

    @GetMapping("/customers/{id}")
    public CustomerData customer(@PathVariable long id) {
        return dataOf(found(customers.findById(id)));
    }

    @PostMapping("/customers")
    @ResponseStatus(HttpStatus.CREATED)
    public CustomerData add(@RequestBody CustomerData customer) {
        return dataOf(customers.save(new Customer(customer.name(), customer.email(), customer.loyaltyLevel())));
    }

    @GetMapping("/order-statuses/{id}")
    public OrderStatusData status(@PathVariable long id) {
        return dataOf(found(statuses.findById(id)));
    }

    @PostMapping("/order-statuses")
    @ResponseStatus(HttpStatus.CREATED)
    public OrderStatusData add(@RequestBody OrderStatusData status) {
        return dataOf(statuses.save(new OrderStatus(status.id(), status.code(), status.label())));
    }

    @GetMapping("/orders/{id}")
    public OrderData order(@PathVariable long id) {
        return dataOf(found(orders.findById(id)));
    }

    @PostMapping("/orders")
    @ResponseStatus(HttpStatus.CREATED)
    public OrderData add(@RequestBody OrderData order) {
        return dataOf(orders.save(new Order(named(customers.findById(order.customerId())), named(statuses.findById(order.statusId())), order.shipBy())));
    }

    @GetMapping("/order-items/{id}")
    public OrderItemData item(@PathVariable long id) {
        return dataOf(found(items.findById(id)));
    }

    @PostMapping("/order-items")
    @ResponseStatus(HttpStatus.CREATED)
    public OrderItemData add(@RequestBody OrderItemData item) {
        return dataOf(items.save(new OrderItem(named(orders.findById(item.orderId())), named(books.findById(item.bookId())), item.quantity())));
    }

    @GetMapping("/reviews/{id}")
    public ReviewData review(@PathVariable long id) {
        return dataOf(found(reviews.findById(id)));
    }

    @PostMapping("/reviews")
    @ResponseStatus(HttpStatus.CREATED)
    public ReviewData add(@RequestBody ReviewData review) {
        return dataOf(reviews.save(new Review(named(books.findById(review.bookId())), named(customers.findById(review.customerId())), review.stars(), review.text())));
    }

    /** The row that an address names, or the answer that there is none. */
    private static <T> T found(Optional<T> row) {
        return row.orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    /** The row that a new row names by its key, or the answer that the request is wrong. */
    private static <T> T named(Optional<T> row) {
        return row.orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "The request names a row that does not exist."));
    }

    private static CustomerData dataOf(Customer customer) {
        return new CustomerData(customer.getId(), customer.getName(), customer.getEmail(), customer.getCreatedAt(), customer.getLoyaltyLevel());
    }

    private static OrderStatusData dataOf(OrderStatus status) {
        return new OrderStatusData(status.getId(), status.getCode(), status.getLabel());
    }

    private static OrderData dataOf(Order order) {
        return new OrderData(order.getId(), order.getCustomer().getId(), order.getOrderStatus().getId(), order.getCreatedAt(), order.getTotalCents(), order.getShipBy());
    }

    private static OrderItemData dataOf(OrderItem item) {
        return new OrderItemData(item.getId(), item.getOrder().getId(), item.getBook().getId(), item.getQuantity(), item.getPriceCents());
    }

    private static ReviewData dataOf(Review review) {
        return new ReviewData(review.getId(), review.getBook().getId(), review.getCustomer().getId(), review.getStars(), review.getText(), review.getCreatedAt());
    }
}
