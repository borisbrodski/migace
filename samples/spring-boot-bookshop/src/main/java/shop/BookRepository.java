package shop;

import org.springframework.data.jpa.repository.JpaRepository;

/** The books in the database. */
public interface BookRepository extends JpaRepository<Book, Long> {
}
