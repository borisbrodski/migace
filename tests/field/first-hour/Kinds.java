import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.*;
import java.util.*;
import org.hibernate.annotations.*;
import org.hibernate.type.SqlTypes;

// Entities of the bookshop as people write them. For every kind the class of the first release, <Kind>1, and that of the second, <Kind>2,
// with the change that such a project makes sooner or later.

class Enum1 { enum Place { HALL, CELLAR }
    @Entity(name = "Shelf") @Table(name = "shelf") public static class Shelf { @Id @GeneratedValue Long id; @Enumerated(EnumType.STRING) @Column(nullable = false, length = 10) Place place; } }
class Enum2 { enum Place { HALL, CELLAR, WINDOW }
    @Entity(name = "Shelf") @Table(name = "shelf") public static class Shelf { @Id @GeneratedValue Long id; @Enumerated(EnumType.STRING) @Column(nullable = false, length = 10) Place place; } }

class Ordinal1 { enum Size { SMALL, LARGE }
    @Entity(name = "Parcel") @Table(name = "parcel") public static class Parcel { @Id @GeneratedValue Long id; Size size; } }
class Ordinal2 { enum Size { SMALL, LARGE, HUGE }
    @Entity(name = "Parcel") @Table(name = "parcel") public static class Parcel { @Id @GeneratedValue Long id; Size size; } }

class NamedEnum1 { enum Cover { HARD, SOFT }
    @Entity(name = "Edition") @Table(name = "edition") public static class Edition { @Id @GeneratedValue Long id; @JdbcTypeCode(SqlTypes.NAMED_ENUM) @Column(nullable = false) Cover cover; } }
class NamedEnum2 { enum Cover { HARD, SOFT, LEATHER }
    @Entity(name = "Edition") @Table(name = "edition") public static class Edition { @Id @GeneratedValue Long id; @JdbcTypeCode(SqlTypes.NAMED_ENUM) @Column(nullable = false) Cover cover; } }

class Embedded1 {
    @Embeddable public static class Address { @Column(nullable = false) String street; @Column(nullable = false, length = 10) String zip; String city; }
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer { @Id @GeneratedValue Long id; @Embedded Address home; } }
class Embedded2 {
    @Embeddable public static class Address { @Column(nullable = false) String street; @Column(nullable = false, length = 10) String zip; String city; @Column(length = 2) String country; }
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer { @Id @GeneratedValue Long id; @Embedded Address home;
        @Embedded @AttributeOverrides({ @AttributeOverride(name = "street", column = @Column(name = "bill_street")), @AttributeOverride(name = "zip", column = @Column(name = "bill_zip", length = 10)), @AttributeOverride(name = "city", column = @Column(name = "bill_city")), @AttributeOverride(name = "country", column = @Column(name = "bill_country", length = 2)) }) Address bill; } }

class Elements1 {
    @Entity(name = "Book") @Table(name = "book") public static class Book { @Id @GeneratedValue Long id; @Column(nullable = false) String title; @ElementCollection Set<String> tags = new HashSet<>(Set.of("new", "old")); } }
class Elements2 { enum Channel { SHOP, WEB }
    @Entity(name = "Book") @Table(name = "book") public static class Book { @Id @GeneratedValue Long id; @Column(nullable = false) String title; @ElementCollection Set<String> tags = new HashSet<>(Set.of("new", "old"));
        @ElementCollection @OrderColumn List<String> authors = new ArrayList<>(List.of("a", "b")); @ElementCollection @Enumerated(EnumType.STRING) Set<Channel> channels = new HashSet<>(Set.of(Channel.WEB)); @ElementCollection Map<String, Integer> prices = new HashMap<>(Map.of("EUR", 1)); } }

class Single1 {
    @Entity(name = "Payment") @Table(name = "payment") public static abstract class Payment { @Id @GeneratedValue Long id; @Column(nullable = false) long cents; }
    @Entity(name = "Card") public static class Card extends Payment { @Column(length = 4) String digits; }
    @Entity(name = "Cash") public static class Cash extends Payment { } }
class Single2 {
    @Entity(name = "Payment") @Table(name = "payment") public static abstract class Payment { @Id @GeneratedValue Long id; @Column(nullable = false) long cents; }
    @Entity(name = "Card") public static class Card extends Payment { @Column(length = 4) String digits; }
    @Entity(name = "Cash") public static class Cash extends Payment { }
    @Entity(name = "Voucher") public static class Voucher extends Payment { @Column(length = 20) String code; } }

class Joined1 {
    @Entity(name = "Article") @Table(name = "article") @Inheritance(strategy = InheritanceType.JOINED) public static class Article { @Id @GeneratedValue Long id; @Column(nullable = false) String title; }
    @Entity(name = "Novel") @Table(name = "novel") public static class Novel extends Article { int pages; } }
class Joined2 {
    @Entity(name = "Article") @Table(name = "article") @Inheritance(strategy = InheritanceType.JOINED) public static class Article { @Id @GeneratedValue Long id; @Column(nullable = false) String title; }
    @Entity(name = "Novel") @Table(name = "novel") public static class Novel extends Article { int pages; }
    @Entity(name = "AudioBook") @Table(name = "audio_book") public static class AudioBook extends Article { @Column(nullable = false) int minutes; } }

class PerClass1 {
    @Entity(name = "Stock") @Inheritance(strategy = InheritanceType.TABLE_PER_CLASS) public static abstract class Stock { @Id @GeneratedValue Long id; @Column(nullable = false) int pieces; }
    @Entity(name = "ShopStock") @Table(name = "shop_stock") public static class ShopStock extends Stock { @Column(length = 5) String shelf; } }
class PerClass2 {
    @Entity(name = "Stock") @Inheritance(strategy = InheritanceType.TABLE_PER_CLASS) public static abstract class Stock { @Id @GeneratedValue Long id; @Column(nullable = false) int pieces; LocalDate counted; }
    @Entity(name = "ShopStock") @Table(name = "shop_stock") public static class ShopStock extends Stock { @Column(length = 5) String shelf; }
    @Entity(name = "HouseStock") @Table(name = "house_stock") public static class HouseStock extends Stock { int row; } }

class Versioned1 {
    @Entity(name = "Cart") @Table(name = "cart") public static class Cart { @Id @GeneratedValue Long id; @Column(nullable = false) String owner; } }
class Versioned2 {
    @Entity(name = "Cart") @Table(name = "cart") public static class Cart { @Id @GeneratedValue Long id; @Column(nullable = false) String owner; @Version long version; @CreationTimestamp Instant created; @UpdateTimestamp @Column(nullable = false) Instant changed; } }

class Lob1 {
    @Entity(name = "Picture") @Table(name = "picture") public static class Picture { @Id @GeneratedValue Long id; @Lob @Column(nullable = false) byte[] image; } }
class Lob2 {
    @Entity(name = "Picture") @Table(name = "picture") public static class Picture { @Id @GeneratedValue Long id; @Lob @Column(nullable = false) byte[] image; @Lob String description; byte[] thumb; @Column(length = 100000) String longText; } }

class Composite1 {
    @Embeddable public static class LineKey implements java.io.Serializable { long orderId; int line; public boolean equals(Object o) { return o instanceof LineKey k && k.orderId == orderId && k.line == line; } public int hashCode() { return line; } }
    @Entity(name = "OrderLine") @Table(name = "order_line") public static class OrderLine { @EmbeddedId LineKey id; @Column(nullable = false) int amount; } }
class Composite2 {
    @Embeddable public static class LineKey implements java.io.Serializable { long orderId; int line; public boolean equals(Object o) { return o instanceof LineKey k && k.orderId == orderId && k.line == line; } public int hashCode() { return line; } }
    @Entity(name = "OrderLine") @Table(name = "order_line") public static class OrderLine { @EmbeddedId LineKey id; @Column(nullable = false) int amount; }
    @Entity(name = "Returned") @Table(name = "returned") public static class Returned { @Id @GeneratedValue Long id; @ManyToOne(optional = false) OrderLine line; String reason; } }

class ManyToMany1 {
    @Entity(name = "Author") @Table(name = "author") public static class Author { @Id @GeneratedValue Long id; @Column(nullable = false) String name; }
    @Entity(name = "Book") @Table(name = "book") public static class Book { @Id @GeneratedValue Long id; @ManyToMany Set<Author> authors = new HashSet<>(); } }
class ManyToMany2 {
    @Entity(name = "Author") @Table(name = "author") public static class Author { @Id @GeneratedValue Long id; @Column(nullable = false) String name; }
    @Entity(name = "Genre") @Table(name = "genre") public static class Genre { @Id @GeneratedValue Long id; @Column(nullable = false, unique = true) String name; }
    @Entity(name = "Book") @Table(name = "book") public static class Book { @Id @GeneratedValue Long id; @ManyToMany Set<Author> authors = new HashSet<>(); @ManyToMany @JoinTable(name = "book_genre") Set<Genre> genres = new HashSet<>(); @OneToMany @JoinColumn(name = "prequel_id") List<Book> sequels = new ArrayList<>(); } }

class Identity1 {
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer { @Id @GeneratedValue(strategy = GenerationType.IDENTITY) Long id; @Column(nullable = false) String name; } }
class Identity2 {
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer { @Id @GeneratedValue(strategy = GenerationType.IDENTITY) Long id; @Column(nullable = false) String name; }
    @Entity(name = "Card") @Table(name = "card") public static class Card { @Id @GeneratedValue(strategy = GenerationType.IDENTITY) Long id; @OneToOne(optional = false) Customer customer; } }

class Sequence1 {
    @Entity(name = "Invoice") @Table(name = "invoice") public static class Invoice { @Id @GeneratedValue(generator = "inv") @SequenceGenerator(name = "inv", sequenceName = "invoice_no", allocationSize = 1) Long id; @Column(nullable = false) long cents; } }
class Sequence2 {
    @Entity(name = "Invoice") @Table(name = "invoice") public static class Invoice { @Id @GeneratedValue(generator = "inv") @SequenceGenerator(name = "inv", sequenceName = "invoice_no", allocationSize = 20) Long id; @Column(nullable = false) long cents; }
    @Entity(name = "Refund") @Table(name = "refund") public static class Refund { @Id @GeneratedValue(generator = "ref") @SequenceGenerator(name = "ref", sequenceName = "refund_no", initialValue = 1000, allocationSize = 10) Long id; @ManyToOne(optional = false) Invoice invoice; } }

class TableGen1 {
    @Entity(name = "Ticket") @Table(name = "ticket") public static class Ticket { @Id @GeneratedValue(strategy = GenerationType.TABLE) Long id; String text; } }
class TableGen2 {
    @Entity(name = "Ticket") @Table(name = "ticket") public static class Ticket { @Id @GeneratedValue(strategy = GenerationType.TABLE) Long id; String text; boolean done; } }

class Quoted1 {
    @Entity(name = "Order") @Table(name = "`order`") public static class Order { @Id @GeneratedValue Long id; @Column(name = "`shipTo`", nullable = false) String shipTo; @Column(name = "`user`") String user; } }
class Quoted2 {
    @Entity(name = "Order") @Table(name = "`order`") public static class Order { @Id @GeneratedValue Long id; @Column(name = "`shipTo`", nullable = false) String shipTo; @Column(name = "`user`") String user; @Column(name = "`desc`") String desc; @Column(name = "`Gift Note`", nullable = false) String gift; }
    @Entity(name = "Group") @Table(name = "`Group`") public static class Group { @Id @GeneratedValue Long id; @ManyToOne(optional = false) @JoinColumn(name = "`Order`") Order order; } }

class OwnSchema1 {
    @Entity(name = "Book") @Table(name = "book", schema = "shop") public static class Book { @Id @GeneratedValue Long id; @Column(nullable = false) String title; } }
class OwnSchema2 {
    @Entity(name = "Book") @Table(name = "book", schema = "shop") public static class Book { @Id @GeneratedValue Long id; @Column(nullable = false) String title; Integer pages; } }

class DefaultSchema1 {
    @Entity(name = "Book") @Table(name = "book") public static class Book { @Id @GeneratedValue Long id; @Column(nullable = false) String title; } }
class DefaultSchema2 {
    @Entity(name = "Book") @Table(name = "book") public static class Book { @Id @GeneratedValue Long id; @Column(nullable = false) String title; Integer pages; } }

class Types1 {
    @Entity(name = "Fact") @Table(name = "fact") public static class Fact { @Id @GeneratedValue(strategy = GenerationType.UUID) UUID id; @Column(nullable = false) Instant at; @Column(nullable = false, precision = 10, scale = 2) BigDecimal price; } }
class Types2 {
    @Entity(name = "Fact") @Table(name = "fact") public static class Fact { @Id @GeneratedValue(strategy = GenerationType.UUID) UUID id; @Column(nullable = false) Instant at; @Column(nullable = false, precision = 12, scale = 2) BigDecimal price;
        boolean open; Boolean maybe; double weight; float ratio; short few; LocalDate day; LocalTime time; LocalDateTime local; OffsetDateTime sent; Duration length; UUID other; BigDecimal free; String[] words; char letter = 'x'; } }

class Rules1 {
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer { @Id @GeneratedValue Long id; @Column(nullable = false, length = 100) String email; @Column(length = 50) String phone; } }
class Rules2 {
    @Entity(name = "Customer") @Table(name = "customer", indexes = @jakarta.persistence.Index(columnList = "phone, email desc"), uniqueConstraints = @UniqueConstraint(columnNames = { "email", "phone" })) public static class Customer { @Id @GeneratedValue Long id; @Column(nullable = false, length = 100, unique = true) String email; @Column(length = 200) String phone; @ColumnDefault("0") @Column(nullable = false) int points; @Check(constraints = "age >= 0") Integer age; @Comment("what the shop calls the customer") String nick; } }

class SecondTable1 {
    @Entity(name = "Book") @Table(name = "book") public static class Book { @Id @GeneratedValue Long id; @Column(nullable = false) String title; } }
class SecondTable2 {
    @Entity(name = "Book") @Table(name = "book") @SecondaryTable(name = "book_text") @SoftDelete public static class Book { @Id @GeneratedValue Long id; @Column(nullable = false) String title; @Column(table = "book_text") String blurb; @ManyToOne Book part; } }

class OneToOne1 {
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer { @Id @GeneratedValue Long id; String name; } }
class OneToOne2 {
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer { @Id @GeneratedValue Long id; String name; }
    @Entity(name = "Profile") @Table(name = "profile") public static class Profile { @Id Long id; @MapsId @OneToOne(optional = false) Customer customer; @Column(nullable = false) String motto; } }

class Audited1 {
    @MappedSuperclass public static abstract class Base { @Id @GeneratedValue Long id; }
    @Entity(name = "Book") @Table(name = "book") public static class Book extends Base { @Column(nullable = false) String title; }
    @Entity(name = "Review") @Table(name = "review") public static class Review extends Base { @ManyToOne(optional = false) Book book; int stars; } }
class Audited2 {
    @MappedSuperclass public static abstract class Base { @Id @GeneratedValue Long id; @Column(nullable = false, updatable = false) Instant createdAt; @Column(nullable = false) String createdBy; }
    @Entity(name = "Book") @Table(name = "book") public static class Book extends Base { @Column(nullable = false) String title; }
    @Entity(name = "Review") @Table(name = "review") public static class Review extends Base { @ManyToOne(optional = false) Book book; int stars; } }

class NewNamedEnum1 {
    @Entity(name = "Edition") @Table(name = "edition") public static class Edition { @Id @GeneratedValue Long id; } }
class NewNamedEnum2 { enum Cover { HARD, SOFT }
    @Entity(name = "Edition") @Table(name = "edition") public static class Edition { @Id @GeneratedValue Long id; @JdbcTypeCode(SqlTypes.NAMED_ENUM) Cover cover; } }

class NewEnum1 {
    @Entity(name = "Shelf") @Table(name = "shelf") public static class Shelf { @Id @GeneratedValue Long id; } }
class NewEnum2 { enum Place { HALL, CELLAR } enum Size { SMALL, LARGE }
    @Entity(name = "Shelf") @Table(name = "shelf") public static class Shelf { @Id @GeneratedValue Long id; @Enumerated(EnumType.STRING) @Column(length = 10) Place place; Size size; } }

class NewTableGen1 {
    @Entity(name = "Shop") @Table(name = "shop") public static class Shop { @Id @GeneratedValue Long id; } }
class NewTableGen2 {
    @Entity(name = "Shop") @Table(name = "shop") public static class Shop { @Id @GeneratedValue Long id; }
    @Entity(name = "Ticket") @Table(name = "ticket") public static class Ticket { @Id @GeneratedValue(strategy = GenerationType.TABLE) Long id; String text; } }

class TwoSchemas1 {
    @Entity(name = "Book") @Table(name = "book") public static class Book { @Id @GeneratedValue(strategy = GenerationType.IDENTITY) Long id; @Column(nullable = false) String title; }
    @Entity(name = "Change") @Table(name = "change", schema = "audit") public static class Change { @Id @GeneratedValue(strategy = GenerationType.IDENTITY) Long id; @Column(nullable = false) String what; } }
class TwoSchemas2 {
    @Entity(name = "Book") @Table(name = "book") public static class Book { @Id @GeneratedValue(strategy = GenerationType.IDENTITY) Long id; @Column(nullable = false) String title; }
    @Entity(name = "Change") @Table(name = "change", schema = "audit") public static class Change { @Id @GeneratedValue(strategy = GenerationType.IDENTITY) Long id; @Column(nullable = false) String what; String author; } }

class SequenceDown1 {
    @Entity(name = "Invoice") @Table(name = "invoice") public static class Invoice { @Id @GeneratedValue(generator = "inv") @SequenceGenerator(name = "inv", sequenceName = "invoice_no", allocationSize = 50) Long id; @Column(nullable = false) long cents; } }
class SequenceDown2 {
    @Entity(name = "Invoice") @Table(name = "invoice") public static class Invoice { @Id @GeneratedValue(generator = "inv") @SequenceGenerator(name = "inv", sequenceName = "invoice_no", allocationSize = 1) Long id; @Column(nullable = false) long cents; } }

// Changes of the very columns that both versions of the application work on.
class Renamed1 {
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer { @Id @GeneratedValue Long id; @Column(nullable = false, length = 80, unique = true) String mail; String phone; } }
class Renamed2 {
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer { @Id @GeneratedValue Long id; @Column(nullable = false, length = 80, unique = true) String email; String phone; } }

class RenamedReference1 {
    @Entity(name = "Book") @Table(name = "book") public static class Book { @Id @GeneratedValue Long id; String title; }
    @Entity(name = "Review") @Table(name = "review") public static class Review { @Id @GeneratedValue Long id; @ManyToOne(optional = false) @JoinColumn(name = "book_id") Book book; } }
class RenamedReference2 {
    @Entity(name = "Book") @Table(name = "book") public static class Book { @Id @GeneratedValue Long id; String title; }
    @Entity(name = "Review") @Table(name = "review") public static class Review { @Id @GeneratedValue Long id; @ManyToOne(optional = false) @JoinColumn(name = "about_id") Book about; } }

class Dropped1 {
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer { @Id @GeneratedValue Long id; @Column(nullable = false) String name; @Column(nullable = false, unique = true) String fax; Integer age; } }
class Dropped2 {
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer { @Id @GeneratedValue Long id; @Column(nullable = false) String name; } }

class Optional1 {
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer { @Id @GeneratedValue Long id; @Column(nullable = false) String name; } }
class Optional2 {
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer { @Id @GeneratedValue Long id; String name; } }

class NewDefault1 {
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer { @Id @GeneratedValue Long id; @Column(nullable = false) String name; } }
class NewDefault2 {
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer { @Id @GeneratedValue Long id; @Column(nullable = false) String name; @ColumnDefault("0") @Column(nullable = false) int points; @ColumnDefault("false") @Column(nullable = false) boolean vip; } }

class DroppedEntity1 {
    @Entity(name = "Book") @Table(name = "book") public static class Book { @Id @GeneratedValue Long id; String title; }
    @Entity(name = "Note") @Table(name = "note") public static class Note { @Id @GeneratedValue Long id; @ManyToOne(optional = false) Book book; String text; } }
class DroppedEntity2 {
    @Entity(name = "Book") @Table(name = "book") public static class Book { @Id @GeneratedValue Long id; String title; } }

class Mandatory1 {
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer { @Id @GeneratedValue Long id; String name; } }
class Mandatory2 {
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer { @Id @GeneratedValue Long id; @Column(nullable = false) String name; } }

class Wider1 {
    @Entity(name = "Invoice") @Table(name = "invoice") public static class Invoice { @Id @GeneratedValue Long id; @Column(nullable = false) int cents; } }
class Wider2 {
    @Entity(name = "Invoice") @Table(name = "invoice") public static class Invoice { @Id @GeneratedValue Long id; @Column(nullable = false) long cents; } }

class NewMandatory1 {
    @Entity(name = "Ticket") @Table(name = "ticket") public static class Ticket { @Id @GeneratedValue Long id; String text; } }
class NewMandatory2 {
    @Entity(name = "Ticket") @Table(name = "ticket") public static class Ticket { @Id @GeneratedValue Long id; String text; @Column(nullable = false) boolean done; } }

class NewVersion1 {
    @Entity(name = "Cart") @Table(name = "cart") public static class Cart { @Id @GeneratedValue Long id; @Column(nullable = false) String owner; } }
class NewVersion2 {
    @Entity(name = "Cart") @Table(name = "cart") public static class Cart { @Id @GeneratedValue Long id; @Column(nullable = false) String owner; @Version long version; } }

// The same change as NewMandatory; the answer gives the column a default between the phases.
class DefaultBetween1 {
    @Entity(name = "Ticket") @Table(name = "ticket") public static class Ticket { @Id @GeneratedValue Long id; String text; } }
class DefaultBetween2 {
    @Entity(name = "Ticket") @Table(name = "ticket") public static class Ticket { @Id @GeneratedValue Long id; String text; @Column(nullable = false) boolean done; } }

// The changes of an ordinary week that the kinds above leave out.
class LongerKey1 {
    @Entity(name = "Author") @Table(name = "author") public static class Author { @Id @GeneratedValue Integer id; @Column(nullable = false) String name; }
    @Entity(name = "Book") @Table(name = "book") public static class Book { @Id @GeneratedValue Integer id; @Column(nullable = false) String title; @ManyToOne(optional = false) Author author; } }
class LongerKey2 {
    @Entity(name = "Author") @Table(name = "author") public static class Author { @Id @GeneratedValue Long id; @Column(nullable = false) String name; }
    @Entity(name = "Book") @Table(name = "book") public static class Book { @Id @GeneratedValue Long id; @Column(nullable = false) String title; @ManyToOne(optional = false) Author author; } }

class TableRenamed1 {
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer { @Id @GeneratedValue Long id; @Column(nullable = false, unique = true) String email; }
    @Entity(name = "Purchase") @Table(name = "purchase") public static class Purchase { @Id @GeneratedValue Long id; @ManyToOne(optional = false) Customer customer; } }
class TableRenamed2 {
    @Entity(name = "Customer") @Table(name = "client") public static class Customer { @Id @GeneratedValue Long id; @Column(nullable = false, unique = true) String email; }
    @Entity(name = "Purchase") @Table(name = "purchase") public static class Purchase { @Id @GeneratedValue Long id; @ManyToOne(optional = false) Customer customer; } }

class Zoned1 {
    @Entity(name = "Visit") @Table(name = "visit") public static class Visit { @Id @GeneratedValue Long id; @Column(nullable = false) LocalDateTime at; } }
class Zoned2 {
    @Entity(name = "Visit") @Table(name = "visit") public static class Visit { @Id @GeneratedValue Long id; @Column(nullable = false) OffsetDateTime at; } }

class Shorter1 {
    @Entity(name = "Country") @Table(name = "country") public static class Country { @Id @GeneratedValue Long id; @Column(nullable = false) String code; } }
class Shorter2 {
    @Entity(name = "Country") @Table(name = "country") public static class Country { @Id @GeneratedValue Long id; @Column(nullable = false, length = 40) String code; } }

class OrdinalToString1 { enum State { OPEN, PAID }
    @Entity(name = "Bill") @Table(name = "bill") public static class Bill { @Id @GeneratedValue Long id; @Column(nullable = false) State state = State.OPEN; } }
class OrdinalToString2 { enum State { OPEN, PAID }
    @Entity(name = "Bill") @Table(name = "bill") public static class Bill { @Id @GeneratedValue Long id; @Enumerated(EnumType.STRING) @Column(nullable = false) State state = State.OPEN; } }

class OneToManyJoin1 {
    @Entity(name = "Chapter") @Table(name = "chapter") public static class Chapter { @Id @GeneratedValue Long id; @Column(nullable = false) String title; }
    @Entity(name = "Book") @Table(name = "book") public static class Book { @Id @GeneratedValue Long id; @OneToMany(cascade = jakarta.persistence.CascadeType.ALL) List<Chapter> chapters = new ArrayList<>(); } }
class OneToManyJoin2 {
    @Entity(name = "Chapter") @Table(name = "chapter") public static class Chapter { @Id @GeneratedValue Long id; @Column(nullable = false) String title; }
    @Entity(name = "Book") @Table(name = "book") public static class Book { @Id @GeneratedValue Long id; @OneToMany(cascade = jakarta.persistence.CascadeType.ALL) @JoinColumn(name = "book_id") List<Chapter> chapters = new ArrayList<>(); } }

class TextGrows1 {
    @Entity(name = "Note") @Table(name = "note") public static class Note { @Id @GeneratedValue Long id; String body; } }
class TextGrows2 {
    @Entity(name = "Note") @Table(name = "note") public static class Note { @Id @GeneratedValue Long id; @Column(columnDefinition = "text") String body; } }

class SoftDelete1 {
    @Entity(name = "Coupon") @Table(name = "coupon") public static class Coupon { @Id @GeneratedValue Long id; @Column(nullable = false) String code; } }
class SoftDelete2 {
    @Entity(name = "Coupon") @Table(name = "coupon") @org.hibernate.annotations.SoftDelete public static class Coupon { @Id @GeneratedValue Long id; @Column(nullable = false) String code; } }

class UniqueTogether1 {
    @Entity(name = "Seat") @Table(name = "seat") public static class Seat { @Id @GeneratedValue Long id; @Column(nullable = false) String room; int number; } }
class UniqueTogether2 {
    @Entity(name = "Seat") @Table(name = "seat", uniqueConstraints = @UniqueConstraint(columnNames = {"room", "number"}), indexes = @Index(columnList = "number desc")) public static class Seat { @Id @GeneratedValue Long id; @Column(nullable = false) String room; int number; } }

// Hibernate 5 gave every entity its number from hibernate_sequence; Hibernate 6 has a sequence for each.
class HibernateSix1 {
    @Entity(name = "Author") @Table(name = "author") public static class Author { @Id @GeneratedValue(generator = "g") @SequenceGenerator(name = "g", sequenceName = "hibernate_sequence", allocationSize = 1) Long id; @Column(nullable = false) String name; }
    @Entity(name = "Book") @Table(name = "book") public static class Book { @Id @GeneratedValue(generator = "h") @SequenceGenerator(name = "h", sequenceName = "hibernate_sequence", allocationSize = 1) Long id; @Column(nullable = false) String title; } }
class HibernateSix2 {
    @Entity(name = "Author") @Table(name = "author") public static class Author { @Id @GeneratedValue Long id; @Column(nullable = false) String name; }
    @Entity(name = "Book") @Table(name = "book") public static class Book { @Id @GeneratedValue Long id; @Column(nullable = false) String title; } }

class IdentityToSequence1 {
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer { @Id @GeneratedValue(strategy = GenerationType.IDENTITY) Long id; @Column(nullable = false) String email; } }
class IdentityToSequence2 {
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer { @Id @GeneratedValue(strategy = GenerationType.SEQUENCE) Long id; @Column(nullable = false) String email; } }

class SequenceToIdentity1 {
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer { @Id @GeneratedValue(strategy = GenerationType.SEQUENCE) Long id; @Column(nullable = false) String email; } }
class SequenceToIdentity2 {
    @Entity(name = "Customer") @Table(name = "customer") public static class Customer { @Id @GeneratedValue(strategy = GenerationType.IDENTITY) Long id; @Column(nullable = false) String email; } }

class SequenceRenamed1 {
    @Entity(name = "Invoice") @Table(name = "invoice") public static class Invoice { @Id @GeneratedValue(generator = "i") @SequenceGenerator(name = "i", sequenceName = "inv") Long id; String text; } }
class SequenceRenamed2 {
    @Entity(name = "Invoice") @Table(name = "invoice") public static class Invoice { @Id @GeneratedValue(generator = "i") @SequenceGenerator(name = "i", sequenceName = "invoice_number") Long id; String text; } }
