package shop;

import org.springframework.data.jpa.repository.JpaRepository;

// The tables of the shop, each as Spring Data reads and writes it.

interface Customers extends JpaRepository<Customer, Long> {
}

interface Books extends JpaRepository<Book, Long> {
}

interface OrderStatuses extends JpaRepository<OrderStatus, Long> {
}

interface Orders extends JpaRepository<Order, Long> {
}

interface OrderItems extends JpaRepository<OrderItem, Long> {
}

interface Reviews extends JpaRepository<Review, Long> {
}
