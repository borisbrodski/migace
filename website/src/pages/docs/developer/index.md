---
layout: ../../../layouts/Doc.astro
title: Writing migrations
description: For the developer - what you will be able to do with MIG-Ace, what you need, and the pages of this path in their order.
lead: At the end of this path you can change an entity class and get a migration for it that is proven on databases with data, in every build. You can write the migrations that no tool can guess, such as moving data from one column to another, and release them. And you can make a change that is safe while older instances of your application still run.
audience: developer
---

## Who this is for

You develop an application with Hibernate and PostgreSQL, and you change its schema. You write the migrations, or you let MIG-Ace write them and you check them.

Somebody runs your releases: a colleague, an operations team, a customer. They have [a path of their own](/docs/host/), in the words of a database. You do not have to explain MIG-Ace to them.

## What you need

- A Java project that uses Hibernate, built with Gradle. Without Gradle, the commands come as an npm package.
- PostgreSQL in production.

You need no Docker and no PostgreSQL on your computer. MIG-Ace runs the databases of its proof in memory.

## The path

Read the pages in this order. Each builds on those before it.

1. **The first project.** [Getting started](/docs/getting-started/) follows one small change from the entity class to a proven migration that runs from your JAR. [The bookshop](/docs/bookshop/) is the example of every page.
2. **Snippets and MigQL.** A migration is a small file, a [snippet](/docs/snippets/), with [statements](/docs/statements/) and [actions](/docs/actions/) in a language that is close to SQL. Then [data migrations](/docs/data-migrations/), [conditions](/docs/conditions/), [native SQL](/docs/native-sql/) for what only PostgreSQL has, and [views, functions and triggers](/docs/views-functions-triggers/).
3. **Test data.** A migration is proven on rows. [Test data](/docs/test-data/) says which rows you give and which MIG-Ace makes.
4. **The proof.** [The proof loop](/docs/proof-loop/) upgrades every older database and compares the result with [the schema your application expects](/docs/desired-schema/).
5. **Generated snippets.** [`mig make`](/docs/generated-snippets/) writes the snippets from the difference, and asks where it cannot know.
6. **Releases.** [Releases and branches](/docs/releases-and-branches/): what is released is guarded, and two branches can each add migrations. [Fixing mistakes](/docs/fixing-mistakes/) is for the migration that was wrong and is already out.
7. **Rolling upgrades.** [Zero-downtime changes](/docs/zero-downtime/) lists the changes that are safe while an older release runs, and shows how to write the others in two phases. [Switching rolling upgrades on and off](/docs/switching-rolling-upgrades/) is for a project that exists.
8. **The build.** [The Gradle plugin](/docs/gradle-plugin/) proves the migrations in `check` and puts the script into your JAR. [With Spring Boot](/docs/spring-boot/), [the commands](/docs/commands/) and [the configuration](/docs/configuration/) are the reference.
9. **The editor.** [Editor support](/docs/editor-support/) knows your schema at every part of a snippet, completes names and reports a wrong one while you type.

## What you hand over

A release of your application carries the migration script and a small runner. That is all the host of the application gets, and all they need. The script describes every step in your words: the `doc` that you write for a snippet and for a part is what an administrator reads when a step waits for a lock or fails at night.

## From the other side

[Hosting an application that brings MIG-Ace](/docs/host/) is the same system as the host sees it: one SQL file, seven tables, and the rights it needs.
