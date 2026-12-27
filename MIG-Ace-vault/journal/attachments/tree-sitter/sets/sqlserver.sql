CREATE TABLE [dbo].[Customer] (
  [Id] BIGINT IDENTITY(1,1) NOT NULL,
  [Email] NVARCHAR(255) NOT NULL,
  [Name] NVARCHAR(200) NOT NULL,
  [Notes] NVARCHAR(MAX) NULL,
  [CreatedAt] DATETIME2(7) NOT NULL CONSTRAINT [DF_Customer_CreatedAt] DEFAULT (SYSUTCDATETIME()),
  [RowVer] ROWVERSION,
  CONSTRAINT [PK_Customer] PRIMARY KEY CLUSTERED ([Id] ASC),
  CONSTRAINT [UQ_Customer_Email] UNIQUE NONCLUSTERED ([Email])
);
--#
CREATE TABLE dbo.Orders (
  Id INT IDENTITY(1,1) PRIMARY KEY,
  CustomerId BIGINT NOT NULL FOREIGN KEY REFERENCES dbo.Customer (Id) ON DELETE CASCADE,
  Status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (Status IN ('OPEN', 'PAID', 'CANCELLED')),
  Total DECIMAL(10,2) NOT NULL DEFAULT 0,
  Payload NVARCHAR(MAX) NULL,
  TotalWithTax AS (Total * 1.19) PERSISTED
) ON [PRIMARY];
--#
ALTER TABLE [dbo].[Orders] ADD [Note] NVARCHAR(500) NULL, [ShippedAt] DATETIME NULL;
--#
ALTER TABLE [dbo].[Orders] ALTER COLUMN [Note] NVARCHAR(MAX) NOT NULL;
--#
ALTER TABLE dbo.Orders DROP COLUMN Note;
--#
ALTER TABLE [dbo].[Orders] WITH CHECK ADD CONSTRAINT [FK_Orders_Status] FOREIGN KEY ([StatusId]) REFERENCES [dbo].[OrderStatus] ([Id]);
--#
ALTER TABLE dbo.Orders ADD CONSTRAINT DF_Orders_Status DEFAULT ('NEW') FOR Status;
--#
ALTER TABLE dbo.Orders DROP CONSTRAINT DF_Orders_Status;
--#
DROP TABLE IF EXISTS dbo.TmpImport;
--#
CREATE NONCLUSTERED INDEX [IX_Orders_Customer] ON [dbo].[Orders] ([CustomerId] ASC) INCLUDE ([Status], [Total]) WHERE [Status] = 'OPEN' WITH (FILLFACTOR = 90, ONLINE = ON);
--#
CREATE UNIQUE CLUSTERED INDEX IX_OrderItem ON dbo.OrderItem (OrderId, LineNumber);
--#
DROP INDEX [IX_Orders_Customer] ON [dbo].[Orders];
--#
EXEC sp_rename 'dbo.Orders.Note', 'Remark', 'COLUMN';
--#
EXECUTE [dbo].[CancelOpenOrders] @Days = 30, @Count = @n OUTPUT;
--#
DECLARE @x INT = 5, @name NVARCHAR(50);
--#
SET @x = @x + 1;
--#
INSERT INTO dbo.Customer (Email, Name) OUTPUT inserted.Id VALUES (N'a@example.org', N'Ada'), (N'b@example.org', N'Bob');
--#
UPDATE o SET o.Total = s.Total FROM dbo.Orders AS o INNER JOIN (SELECT OrderId, SUM(Quantity * Price) AS Total FROM dbo.OrderItem GROUP BY OrderId) AS s ON s.OrderId = o.Id WHERE o.Status <> 'CANCELLED';
--#
DELETE TOP (1000) FROM dbo.Orders WHERE CreatedAt < DATEADD(year, -5, GETDATE());
--#
MERGE INTO dbo.Customer AS t
USING (VALUES (N'a@example.org', N'Ada')) AS s (Email, Name)
ON t.Email = s.Email
WHEN MATCHED AND t.Name <> s.Name THEN UPDATE SET t.Name = s.Name
WHEN NOT MATCHED BY TARGET THEN INSERT (Email, Name) VALUES (s.Email, s.Name)
WHEN NOT MATCHED BY SOURCE THEN DELETE
OUTPUT $action, inserted.Id;
--#
SELECT TOP (10) WITH TIES c.[Name], COUNT(*) AS N, ISNULL(SUM(o.Total), 0) AS Total, CONVERT(VARCHAR(10), o.CreatedAt, 120) AS D,
       ROW_NUMBER() OVER (PARTITION BY c.Id ORDER BY o.CreatedAt DESC) AS Rn
FROM dbo.Customer AS c WITH (NOLOCK)
CROSS APPLY (SELECT TOP 1 * FROM dbo.Orders AS x WHERE x.CustomerId = c.Id ORDER BY x.CreatedAt DESC) AS o
WHERE c.Email LIKE N'%@example.org' AND o.CreatedAt >= DATEADD(day, -30, SYSDATETIME())
GROUP BY c.[Name], c.Id, o.CreatedAt
ORDER BY Total DESC
OPTION (RECOMPILE);
--#
SELECT Id, Name FROM dbo.Customer ORDER BY Id OFFSET 20 ROWS FETCH NEXT 10 ROWS ONLY;
--#
WITH cte AS (SELECT Id, ParentId, 1 AS Depth FROM dbo.Category WHERE ParentId IS NULL UNION ALL SELECT c.Id, c.ParentId, t.Depth + 1 FROM dbo.Category c JOIN cte t ON t.Id = c.ParentId)
SELECT * INTO #tree FROM cte;
--#
CREATE VIEW [dbo].[OpenOrders] WITH SCHEMABINDING AS SELECT [Id], [CustomerId] FROM [dbo].[Orders] WHERE [Status] = 'OPEN';
--#
CREATE PROCEDURE [dbo].[CancelOpenOrders]
  @Days INT = 30,
  @Count INT OUTPUT
AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @Limit DATETIME2 = DATEADD(day, -@Days, SYSUTCDATETIME());
  UPDATE dbo.Orders SET Status = 'CANCELLED' WHERE Status = 'OPEN' AND CreatedAt < @Limit;
  SET @Count = @@ROWCOUNT;
  RETURN 0;
END;
--#
CREATE OR ALTER PROCEDURE dbo.RecalcTotals
AS
BEGIN
  SET XACT_ABORT ON;
  DECLARE @Id INT, @Total DECIMAL(10,2);
  DECLARE cur CURSOR LOCAL FAST_FORWARD FOR SELECT Id FROM dbo.Orders WHERE Status = 'OPEN';
  BEGIN TRY
    BEGIN TRANSACTION;
    OPEN cur;
    FETCH NEXT FROM cur INTO @Id;
    WHILE @@FETCH_STATUS = 0
    BEGIN
      SELECT @Total = COALESCE(SUM(Quantity * Price), 0) FROM dbo.OrderItem WHERE OrderId = @Id;
      IF @Total = 0
        DELETE FROM dbo.Orders WHERE Id = @Id;
      ELSE
      BEGIN
        UPDATE dbo.Orders SET Total = @Total WHERE Id = @Id;
      END
      FETCH NEXT FROM cur INTO @Id;
    END
    CLOSE cur;
    DEALLOCATE cur;
    COMMIT TRANSACTION;
  END TRY
  BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    DECLARE @Msg NVARCHAR(4000) = ERROR_MESSAGE();
    RAISERROR(@Msg, 16, 1);
    THROW;
  END CATCH
END;
--#
CREATE FUNCTION dbo.OrderTotal (@OrderId INT) RETURNS DECIMAL(10,2)
AS
BEGIN
  DECLARE @t DECIMAL(10,2);
  SELECT @t = SUM(Quantity * Price) FROM dbo.OrderItem WHERE OrderId = @OrderId;
  RETURN ISNULL(@t, 0);
END;
--#
CREATE FUNCTION dbo.OrdersOf (@CustomerId BIGINT) RETURNS TABLE AS RETURN (SELECT Id, Total FROM dbo.Orders WHERE CustomerId = @CustomerId);
--#
CREATE TRIGGER [dbo].[trg_Orders_Update] ON [dbo].[Orders] AFTER INSERT, UPDATE
AS
BEGIN
  SET NOCOUNT ON;
  IF UPDATE(Status)
  BEGIN
    INSERT INTO dbo.Audit (OrderId, At) SELECT i.Id, GETUTCDATE() FROM inserted AS i JOIN deleted AS d ON d.Id = i.Id WHERE i.Status <> d.Status;
  END
END;
--#
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'[dbo].[Orders]') AND name = N'Flag')
BEGIN
  ALTER TABLE [dbo].[Orders] ADD [Flag] BIT NOT NULL CONSTRAINT [DF_Orders_Flag] DEFAULT (0);
END
--#
IF OBJECT_ID(N'dbo.TmpImport', N'U') IS NOT NULL
  DROP TABLE dbo.TmpImport;
ELSE
  PRINT N'nothing to drop';
--#
BEGIN TRY
  BEGIN TRANSACTION;
  UPDATE dbo.Orders SET Status = 'PAID' WHERE Id = 42;
  COMMIT;
END TRY
BEGIN CATCH
  ROLLBACK;
  THROW 50001, N'update failed', 1;
END CATCH;
--#
DECLARE @sql NVARCHAR(MAX) = N'SELECT COUNT(*) FROM ' + QUOTENAME(@name);
EXEC sp_executesql @sql, N'@p INT', @p = 1;
--#
CREATE SEQUENCE dbo.OrderSeq AS BIGINT START WITH 1000 INCREMENT BY 1;
--#
SELECT NEXT VALUE FOR dbo.OrderSeq;
--#
CREATE TYPE dbo.IdList AS TABLE (Id INT NOT NULL PRIMARY KEY);
--#
GRANT SELECT, INSERT ON OBJECT::dbo.Orders TO [shop_app];
--#
EXEC sys.sp_addextendedproperty @name = N'MS_Description', @value = N'Sum of the items', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'Orders';
--#
SET IDENTITY_INSERT dbo.Customer ON;
--#
TRUNCATE TABLE dbo.OrderItem;
