/**
 * Known technologies: how to recognise them from dependency names, and a one-line explanation of
 * what each one is. The explanations are hand-written (not AI) so they are always correct.
 */

export type Category =
  | "Frontend framework" | "Mobile / desktop" | "UI & styling" | "State & data fetching"
  | "Backend framework" | "API style" | "Database" | "ORM / database access" | "Auth & security"
  | "Validation" | "AI / ML" | "Messaging & queues" | "Payments" | "Cloud & storage"
  | "Testing" | "Build & tooling" | "Realtime" | "Bots & messaging APIs" | "Observability" | "Scraping & automation";

export type Tech = { id: string; name: string; category: Category; what: string; match: { npm?: string[]; py?: string[]; go?: string[]; rust?: string[]; ruby?: string[]; php?: string[]; dart?: string[]; java?: string[]; dotnet?: string[]; elixir?: string[] } };

export const CATALOG: Tech[] = [
  // ---- frontend
  { id: "react", name: "React", category: "Frontend framework", what: "A library for building user interfaces out of reusable components that re-render when their data changes.", match: { npm: ["react"] } },
  { id: "nextjs", name: "Next.js", category: "Frontend framework", what: "A React framework that adds file-based routing, server rendering and API routes, so one project can hold both the pages and a small backend.", match: { npm: ["next"] } },
  { id: "vue", name: "Vue", category: "Frontend framework", what: "A progressive UI framework built around reactive data and single-file components.", match: { npm: ["vue"] } },
  { id: "nuxt", name: "Nuxt", category: "Frontend framework", what: "A Vue framework with file-based routing and server rendering (Vue's equivalent of Next.js).", match: { npm: ["nuxt"] } },
  { id: "svelte", name: "Svelte / SvelteKit", category: "Frontend framework", what: "A UI framework that compiles components to plain JavaScript at build time; SvelteKit adds routing and a server.", match: { npm: ["svelte", "@sveltejs/kit"] } },
  { id: "angular", name: "Angular", category: "Frontend framework", what: "A full frontend framework from Google with components, dependency injection and a router built in.", match: { npm: ["@angular/core"] } },
  { id: "astro", name: "Astro", category: "Frontend framework", what: "A framework for content-heavy sites that ships plain HTML and only adds JavaScript where it's needed.", match: { npm: ["astro"] } },
  { id: "solid", name: "SolidJS", category: "Frontend framework", what: "A React-like UI library that updates the DOM precisely using fine-grained reactive signals.", match: { npm: ["solid-js"] } },
  { id: "vite", name: "Vite", category: "Build & tooling", what: "A fast development server and bundler for modern frontend projects.", match: { npm: ["vite"] } },
  { id: "react-router", name: "React Router", category: "Frontend framework", what: "Client-side routing for React apps: maps URLs to components without full page reloads.", match: { npm: ["react-router", "react-router-dom"] } },
  { id: "threejs", name: "Three.js", category: "UI & styling", what: "A library for 3D graphics in the browser on top of WebGL.", match: { npm: ["three", "@react-three/fiber"] } },
  // ---- mobile / desktop
  { id: "react-native", name: "React Native", category: "Mobile / desktop", what: "Builds native iOS and Android apps using React components.", match: { npm: ["react-native"] } },
  { id: "expo", name: "Expo", category: "Mobile / desktop", what: "A toolkit around React Native that handles building, device APIs and over-the-air updates.", match: { npm: ["expo"] } },
  { id: "flutter", name: "Flutter", category: "Mobile / desktop", what: "Google's UI toolkit for building mobile, web and desktop apps from one Dart codebase.", match: { dart: ["flutter"] } },
  { id: "electron", name: "Electron", category: "Mobile / desktop", what: "Packages a web app with Chromium and Node.js into a desktop application.", match: { npm: ["electron"] } },
  { id: "tauri", name: "Tauri", category: "Mobile / desktop", what: "Builds small desktop apps with a web frontend and a Rust backend.", match: { npm: ["@tauri-apps/api"], rust: ["tauri"] } },
  // ---- UI & styling
  { id: "tailwind", name: "Tailwind CSS", category: "UI & styling", what: "A utility-first CSS framework: you style elements with small classes like `p-4` and `text-lg` instead of writing CSS files.", match: { npm: ["tailwindcss"] } },
  { id: "shadcn", name: "Radix UI / shadcn", category: "UI & styling", what: "Accessible, unstyled UI building blocks (dialogs, menus, tabs) that you style yourself.", match: { npm: ["@radix-ui/react-slot", "@radix-ui/react-dialog", "@radix-ui/themes"] } },
  { id: "mui", name: "Material UI", category: "UI & styling", what: "A React component library implementing Google's Material Design.", match: { npm: ["@mui/material"] } },
  { id: "chakra", name: "Chakra UI", category: "UI & styling", what: "A React component library with style props and built-in accessibility.", match: { npm: ["@chakra-ui/react"] } },
  { id: "styled", name: "styled-components / Emotion", category: "UI & styling", what: "CSS-in-JS: styles are written inside JavaScript and scoped to components.", match: { npm: ["styled-components", "@emotion/react"] } },
  { id: "framer", name: "Framer Motion / Motion", category: "UI & styling", what: "An animation library for React components.", match: { npm: ["framer-motion", "motion"] } },
  { id: "bootstrap", name: "Bootstrap", category: "UI & styling", what: "A CSS framework with a grid system and ready-made components.", match: { npm: ["bootstrap", "react-bootstrap"] } },
  { id: "charts", name: "Charting library", category: "UI & styling", what: "Draws charts and graphs from data (Recharts, Chart.js, D3 or similar).", match: { npm: ["recharts", "chart.js", "d3", "echarts", "apexcharts"] } },
  // ---- state & data fetching
  { id: "redux", name: "Redux", category: "State & data fetching", what: "A predictable global state container: state changes only through dispatched actions handled by reducers.", match: { npm: ["redux", "@reduxjs/toolkit"] } },
  { id: "zustand", name: "Zustand", category: "State & data fetching", what: "A small global-state library for React based on hooks.", match: { npm: ["zustand"] } },
  { id: "tanstack-query", name: "TanStack Query", category: "State & data fetching", what: "Fetches, caches and refreshes server data in the frontend, so components don't manage loading states by hand.", match: { npm: ["@tanstack/react-query", "react-query"] } },
  { id: "swr", name: "SWR", category: "State & data fetching", what: "A React hook library for fetching data with caching and revalidation.", match: { npm: ["swr"] } },
  { id: "axios", name: "Axios", category: "State & data fetching", what: "An HTTP client for calling APIs from the browser or Node.js.", match: { npm: ["axios"] } },
  { id: "riverpod", name: "Riverpod / Provider / Bloc", category: "State & data fetching", what: "State management for Flutter apps.", match: { dart: ["flutter_riverpod", "riverpod", "provider", "flutter_bloc", "get"] } },
  // ---- backend
  { id: "express", name: "Express", category: "Backend framework", what: "A minimal Node.js web framework: you register routes and middleware functions that handle HTTP requests.", match: { npm: ["express"] } },
  { id: "fastify", name: "Fastify", category: "Backend framework", what: "A fast Node.js web framework with schema-based validation.", match: { npm: ["fastify"] } },
  { id: "nestjs", name: "NestJS", category: "Backend framework", what: "A structured Node.js framework with modules, controllers and dependency injection (inspired by Angular).", match: { npm: ["@nestjs/core"] } },
  { id: "hono", name: "Hono", category: "Backend framework", what: "A small web framework that runs on edge runtimes, Node.js and Bun.", match: { npm: ["hono"] } },
  { id: "koa", name: "Koa", category: "Backend framework", what: "A minimal Node.js framework built around async middleware.", match: { npm: ["koa"] } },
  { id: "django", name: "Django", category: "Backend framework", what: "A batteries-included Python web framework with an ORM, admin panel, auth and templates.", match: { py: ["django"] } },
  { id: "drf", name: "Django REST Framework", category: "API style", what: "Adds serializers, viewsets and auth for building REST APIs on Django.", match: { py: ["djangorestframework"] } },
  { id: "fastapi", name: "FastAPI", category: "Backend framework", what: "A Python API framework that uses type hints for validation and generates OpenAPI docs automatically.", match: { py: ["fastapi"] } },
  { id: "flask", name: "Flask", category: "Backend framework", what: "A minimal Python web framework: routes are functions decorated with the URL they handle.", match: { py: ["flask"] } },
  { id: "streamlit", name: "Streamlit", category: "Frontend framework", what: "Turns Python scripts into interactive web apps, popular for data and ML demos.", match: { py: ["streamlit"] } },
  { id: "gradio", name: "Gradio", category: "Frontend framework", what: "Builds quick web UIs for machine-learning models in Python.", match: { py: ["gradio"] } },
  { id: "gin", name: "Gin", category: "Backend framework", what: "A fast HTTP web framework for Go.", match: { go: ["github.com/gin-gonic/gin"] } },
  { id: "echo", name: "Echo / Fiber / Chi", category: "Backend framework", what: "A Go HTTP framework or router.", match: { go: ["github.com/labstack/echo/v4", "github.com/labstack/echo/v5", "github.com/gofiber/fiber/v2", "github.com/gofiber/fiber/v3", "github.com/go-chi/chi", "github.com/go-chi/chi/v5"] } },
  { id: "gorilla", name: "Gorilla Mux", category: "Backend framework", what: "A Go router that matches requests by path, method and host on top of the standard library's server.", match: { go: ["github.com/gorilla/mux"] } },
  { id: "flamego", name: "Flamego / Macaron", category: "Backend framework", what: "A modular Go web framework where handlers receive what they need by dependency injection.", match: { go: ["github.com/flamego/flamego", "gopkg.in/macaron.v1"] } },
  { id: "phoenix", name: "Phoenix", category: "Backend framework", what: "The main Elixir web framework: a router, controllers and live, server-rendered pages, running on the Erlang VM.", match: { elixir: ["phoenix"] } },
  { id: "actix", name: "Actix Web / Axum", category: "Backend framework", what: "A Rust web framework.", match: { rust: ["actix-web", "axum"] } },
  { id: "rails", name: "Ruby on Rails", category: "Backend framework", what: "A full-stack Ruby framework built on conventions (MVC, ActiveRecord ORM, migrations).", match: { ruby: ["rails"] } },
  { id: "laravel", name: "Laravel", category: "Backend framework", what: "A full-stack PHP framework with routing, the Eloquent ORM, queues and auth.", match: { php: ["laravel/framework"] } },
  { id: "spring", name: "Spring Boot", category: "Backend framework", what: "A Java framework for building production web services with auto-configuration.", match: { java: ["spring-boot"] } },
  { id: "aspnet", name: "ASP.NET Core", category: "Backend framework", what: "Microsoft's C# framework for web APIs and sites: controllers or minimal APIs, dependency injection and middleware.", match: { dotnet: ["aspnetcore"] } },
  { id: "efcore", name: "Entity Framework Core", category: "ORM / database access", what: "The standard .NET ORM: C# classes become tables through a DbContext, with migrations generated from the model.", match: { dotnet: ["microsoft.entityframeworkcore", "microsoft.entityframeworkcore.sqlite", "microsoft.entityframeworkcore.sqlserver", "microsoft.entityframeworkcore.design", "npgsql.entityframeworkcore.postgresql", "pomelo.entityframeworkcore.mysql"] } },
  { id: "jpa", name: "JPA / Hibernate", category: "ORM / database access", what: "Java's standard ORM: classes marked @Entity are mapped to tables, with Hibernate doing the work.", match: { java: ["jpa"] } },
  { id: "mybatis", name: "MyBatis", category: "ORM / database access", what: "A Java data mapper: SQL is written by hand (often in XML files) and mapped to objects.", match: { java: ["mybatis"] } },
  { id: "spring-security", name: "Spring Security", category: "Auth & security", what: "Spring's framework for authentication and authorisation: filters that check who is calling and what they may do.", match: { java: ["spring-security"] } },
  { id: "flyway", name: "Database migrations (Flyway / Liquibase)", category: "ORM / database access", what: "Versioned SQL scripts that change the database schema step by step, applied in order at startup.", match: { java: ["flyway"] } },
  { id: "graphql", name: "GraphQL", category: "API style", what: "An API query language: clients ask for exactly the fields they need from a typed schema.", match: { npm: ["graphql", "@apollo/server", "apollo-server", "@apollo/client"], py: ["graphene", "strawberry-graphql"] } },
  { id: "trpc", name: "tRPC", category: "API style", what: "Type-safe API calls between a TypeScript frontend and backend without writing a schema.", match: { npm: ["@trpc/server"] } },
  { id: "grpc", name: "gRPC", category: "API style", what: "A fast RPC framework using Protocol Buffers for typed service definitions.", match: { npm: ["@grpc/grpc-js"], py: ["grpcio"], go: ["google.golang.org/grpc"] } },
  { id: "uvicorn", name: "Uvicorn / Gunicorn", category: "Backend framework", what: "A production server process that runs a Python web app.", match: { py: ["uvicorn", "gunicorn"] } },
  // ---- databases & ORMs
  { id: "postgres", name: "PostgreSQL", category: "Database", what: "A relational (SQL) database with strong consistency, joins and transactions.", match: { elixir: ["postgrex"], npm: ["pg", "postgres", "@neondatabase/serverless"], py: ["psycopg2", "psycopg2-binary", "psycopg", "asyncpg"], go: ["github.com/lib/pq", "github.com/jackc/pgx/v5"], ruby: ["pg"], java: ["postgresql"], dotnet: ["npgsql", "npgsql.entityframeworkcore.postgresql"] } },
  { id: "mysql", name: "MySQL", category: "Database", what: "A widely used relational (SQL) database.", match: { npm: ["mysql", "mysql2"], py: ["mysqlclient", "pymysql"], ruby: ["mysql2"], java: ["mysql-connector"], dotnet: ["pomelo.entityframeworkcore.mysql", "mysql.data"] } },
  { id: "sqlite", name: "SQLite", category: "Database", what: "A relational database stored in a single file, with no separate server to run.", match: { npm: ["sqlite3", "better-sqlite3", "@libsql/client"], ruby: ["sqlite3"], java: ["sqlite-jdbc"], dotnet: ["microsoft.entityframeworkcore.sqlite", "microsoft.data.sqlite"] } },
  { id: "mongodb", name: "MongoDB", category: "Database", what: "A document database that stores JSON-like records without a fixed table schema.", match: { npm: ["mongodb", "mongoose"], py: ["pymongo", "motor", "mongoengine"] } },
  { id: "redis", name: "Redis", category: "Database", what: "An in-memory key-value store, used for caching, sessions, rate limits and queues.", match: { npm: ["redis", "ioredis", "@upstash/redis"], py: ["redis"] } },
  { id: "supabase", name: "Supabase", category: "Database", what: "A hosted Postgres with auth, storage and an auto-generated API (an open-source Firebase alternative).", match: { npm: ["@supabase/supabase-js"], py: ["supabase"], dart: ["supabase_flutter"] } },
  { id: "firebase", name: "Firebase", category: "Database", what: "Google's app platform: a realtime document database (Firestore), auth, hosting and push notifications.", match: { npm: ["firebase", "firebase-admin"], py: ["firebase-admin"], dart: ["firebase_core", "cloud_firestore"] } },
  { id: "prisma", name: "Prisma", category: "ORM / database access", what: "A TypeScript ORM: you describe tables in schema.prisma and get a typed client plus migrations.", match: { npm: ["prisma", "@prisma/client"] } },
  { id: "drizzle", name: "Drizzle ORM", category: "ORM / database access", what: "A lightweight TypeScript ORM where tables are defined in code and queries look like SQL.", match: { npm: ["drizzle-orm"] } },
  { id: "typeorm", name: "TypeORM", category: "ORM / database access", what: "A TypeScript ORM: classes marked @Entity() become SQL tables, with decorators for columns and relations (the usual choice with NestJS).", match: { npm: ["typeorm", "@nestjs/typeorm"] } },
  { id: "sequelize", name: "Sequelize", category: "ORM / database access", what: "A Node.js ORM: models defined with define() or Model.init() map to SQL tables, with hasMany/belongsTo for relations.", match: { npm: ["sequelize", "sequelize-typescript"] } },
  { id: "mongoose", name: "Mongoose", category: "ORM / database access", what: "Gives MongoDB documents a schema, validation and model methods.", match: { npm: ["mongoose"] } },
  { id: "sqlalchemy", name: "SQLAlchemy", category: "ORM / database access", what: "Python's main SQL toolkit and ORM: tables become Python classes.", match: { py: ["sqlalchemy", "flask-sqlalchemy", "sqlmodel"] } },
  { id: "alembic", name: "Alembic", category: "ORM / database access", what: "Database migrations for SQLAlchemy: versioned scripts that change the schema step by step.", match: { py: ["alembic"] } },
  { id: "ecto", name: "Ecto", category: "ORM / database access", what: "Elixir's database library: schemas, validated changes and composable queries.", match: { elixir: ["ecto_sql", "ecto"] } },
  { id: "gorm", name: "GORM", category: "ORM / database access", what: "The most common ORM for Go.", match: { go: ["gorm.io/gorm"] } },
  // ---- auth & security
  { id: "nextauth", name: "Auth.js / NextAuth", category: "Auth & security", what: "Sign-in for Next.js apps: OAuth providers, sessions and callbacks.", match: { npm: ["next-auth", "@auth/core"] } },
  { id: "clerk", name: "Clerk", category: "Auth & security", what: "Hosted user authentication with ready-made sign-in components.", match: { npm: ["@clerk/nextjs", "@clerk/clerk-react"] } },
  { id: "jwt", name: "JSON Web Tokens", category: "Auth & security", what: "Signed tokens that prove who a user is on each request without a server-side session store.", match: { npm: ["jsonwebtoken", "jose"], py: ["pyjwt", "python-jose"], java: ["jjwt"], dotnet: ["microsoft.aspnetcore.authentication.jwtbearer", "system.identitymodel.tokens.jwt"], ruby: ["jwt"], php: ["tymon/jwt-auth", "firebase/php-jwt"] } },
  { id: "bcrypt", name: "Password hashing", category: "Auth & security", what: "Stores passwords as slow, salted hashes (bcrypt/argon2) so a leaked database doesn't reveal them.", match: { npm: ["bcrypt", "bcryptjs", "argon2"], py: ["bcrypt", "passlib", "argon2-cffi"] } },
  { id: "passport", name: "Passport", category: "Auth & security", what: "Authentication middleware for Express with many login strategies.", match: { npm: ["passport"] } },
  { id: "helmet", name: "Helmet", category: "Auth & security", what: "Sets security-related HTTP headers in Express apps.", match: { npm: ["helmet"] } },
  { id: "cors", name: "CORS middleware", category: "Auth & security", what: "Controls which other websites may call this API from a browser.", match: { npm: ["cors"], py: ["flask-cors", "django-cors-headers"] } },
  { id: "ratelimit", name: "Rate limiting", category: "Auth & security", what: "Caps how many requests a client can make, protecting against abuse and brute force.", match: { npm: ["express-rate-limit", "@upstash/ratelimit", "rate-limiter-flexible"], py: ["slowapi", "django-ratelimit", "flask-limiter"] } },
  // ---- validation
  { id: "zod", name: "Zod", category: "Validation", what: "Declares the expected shape of data and checks it at runtime, giving TypeScript types for free.", match: { npm: ["zod"] } },
  { id: "pydantic", name: "Pydantic", category: "Validation", what: "Validates and parses data into Python objects using type hints.", match: { py: ["pydantic", "pydantic-settings"] } },
  { id: "yup", name: "Yup / Joi", category: "Validation", what: "Schema-based validation for JavaScript objects and forms.", match: { npm: ["yup", "joi"] } },
  { id: "react-hook-form", name: "React Hook Form", category: "Validation", what: "Form state and validation for React with few re-renders.", match: { npm: ["react-hook-form"] } },
  // ---- AI / ML
  { id: "anthropic", name: "Anthropic API (Claude)", category: "AI / ML", what: "Calls Claude models to generate or analyse text.", match: { npm: ["@anthropic-ai/sdk"], py: ["anthropic"] } },
  { id: "openai", name: "OpenAI API", category: "AI / ML", what: "Calls OpenAI models (or any OpenAI-compatible API such as Groq) for text, images or embeddings.", match: { npm: ["openai"], py: ["openai"] } },
  { id: "groq", name: "Groq API", category: "AI / ML", what: "Fast hosted inference for open-weight language models.", match: { npm: ["groq-sdk"], py: ["groq"] } },
  { id: "langchain", name: "LangChain / LlamaIndex", category: "AI / ML", what: "Frameworks for chaining LLM calls, tools and document retrieval (RAG).", match: { npm: ["langchain", "@langchain/core", "llamaindex"], py: ["langchain", "langchain-core", "llama-index"] } },
  { id: "aisdk", name: "Vercel AI SDK", category: "AI / ML", what: "A TypeScript toolkit for streaming LLM responses into web UIs.", match: { npm: ["ai"] } },
  { id: "pytorch", name: "PyTorch", category: "AI / ML", what: "A deep-learning framework for building and training neural networks.", match: { py: ["torch"] } },
  { id: "tensorflow", name: "TensorFlow / Keras", category: "AI / ML", what: "Google's deep-learning framework.", match: { py: ["tensorflow", "keras"], npm: ["@tensorflow/tfjs"] } },
  { id: "transformers", name: "Hugging Face Transformers", category: "AI / ML", what: "Pretrained transformer models (BERT, XLM-R, GPT-style) with training and inference utilities.", match: { py: ["transformers", "datasets", "accelerate"], npm: ["@huggingface/transformers", "@xenova/transformers"] } },
  { id: "sklearn", name: "scikit-learn", category: "AI / ML", what: "Classic machine learning in Python: classifiers, regression, clustering and metrics.", match: { py: ["scikit-learn", "sklearn"] } },
  { id: "pandas", name: "pandas / NumPy", category: "AI / ML", what: "Table and array data manipulation in Python.", match: { py: ["pandas", "numpy"] } },
  { id: "spacy", name: "spaCy / NLTK", category: "AI / ML", what: "Natural-language processing toolkits: tokenising, tagging, named entities.", match: { py: ["spacy", "nltk"] } },
  { id: "opencv", name: "OpenCV / MediaPipe", category: "AI / ML", what: "Computer-vision libraries for images and video (detection, tracking, landmarks).", match: { py: ["opencv-python", "opencv-contrib-python", "mediapipe"] } },
  { id: "vectordb", name: "Vector database", category: "AI / ML", what: "Stores embeddings so you can search by meaning (Pinecone, Chroma, pgvector, Qdrant…).", match: { npm: ["@pinecone-database/pinecone", "chromadb", "@qdrant/js-client-rest"], py: ["pinecone-client", "chromadb", "pgvector", "qdrant-client", "faiss-cpu"] } },
  // ---- messaging, payments, cloud
  { id: "bullmq", name: "Job queue", category: "Messaging & queues", what: "Runs slow work in the background outside the request (BullMQ, Celery, RQ…).", match: { npm: ["bullmq", "bull"], py: ["celery", "rq", "dramatiq"] } },
  { id: "kafka", name: "Kafka / RabbitMQ", category: "Messaging & queues", what: "A message broker that passes events between services.", match: { npm: ["kafkajs", "amqplib"], py: ["kafka-python", "pika", "confluent-kafka"] } },
  { id: "stripe", name: "Stripe", category: "Payments", what: "Online payments: checkout, subscriptions and webhooks.", match: { npm: ["stripe", "@stripe/stripe-js"], py: ["stripe"] } },
  { id: "chapa", name: "Chapa", category: "Payments", what: "An Ethiopian payment gateway (Telebirr, CBE Birr, cards).", match: { npm: ["chapa", "chapa-nodejs"], py: ["chapa"] } },
  { id: "s3", name: "AWS SDK / S3", category: "Cloud & storage", what: "Talks to Amazon Web Services, most often S3 for file storage.", match: { npm: ["@aws-sdk/client-s3", "aws-sdk"], py: ["boto3"] } },
  { id: "cloudinary", name: "Cloudinary / UploadThing", category: "Cloud & storage", what: "Hosted file and image upload, storage and transformation.", match: { npm: ["cloudinary", "uploadthing"], py: ["cloudinary"] } },
  { id: "resend", name: "Email sending", category: "Cloud & storage", what: "Sends transactional email (Resend, Nodemailer, SendGrid…).", match: { npm: ["resend", "nodemailer", "@sendgrid/mail"], py: ["sendgrid"] } },
  { id: "socketio", name: "WebSockets / Socket.IO", category: "Realtime", what: "Keeps a two-way connection open so the server can push updates instantly.", match: { npm: ["socket.io", "socket.io-client", "ws", "pusher", "pusher-js"], py: ["websockets", "channels", "python-socketio"] } },
  { id: "telegram", name: "Telegram bot", category: "Bots & messaging APIs", what: "A bot that users chat with on Telegram, built on the Telegram Bot API.", match: { npm: ["telegraf", "node-telegram-bot-api", "grammy"], py: ["python-telegram-bot", "aiogram", "pytelegrambotapi"] } },
  { id: "telegram-client", name: "Telegram client (MTProto)", category: "Scraping & automation", what: "Logs in to Telegram as a user account (not a bot) to read or send messages, often used to collect channel posts.", match: { npm: ["telegram"], py: ["telethon", "pyrogram"] } },
  { id: "twilio", name: "Twilio", category: "Bots & messaging APIs", what: "Sends SMS, WhatsApp messages and voice calls through an API.", match: { npm: ["twilio"], py: ["twilio"] } },
  { id: "discord", name: "Discord bot", category: "Bots & messaging APIs", what: "Builds bots for Discord servers.", match: { npm: ["discord.js"], py: ["discord.py"] } },
  { id: "puppeteer", name: "Browser automation", category: "Scraping & automation", what: "Controls a real browser from code (Puppeteer, Playwright, Selenium).", match: { npm: ["puppeteer", "playwright", "@playwright/test", "selenium-webdriver"], py: ["playwright", "selenium", "pyppeteer"] } },
  { id: "scraping", name: "HTML scraping", category: "Scraping & automation", what: "Downloads web pages and extracts data from their HTML.", match: { npm: ["cheerio"], py: ["beautifulsoup4", "scrapy", "lxml"] } },
  { id: "sentry", name: "Sentry", category: "Observability", what: "Reports errors and performance problems from production.", match: { npm: ["@sentry/nextjs", "@sentry/node", "@sentry/react"], py: ["sentry-sdk"] } },
  // ---- testing & tooling
  { id: "jest", name: "Jest / Vitest", category: "Testing", what: "Unit-test runners for JavaScript and TypeScript.", match: { npm: ["jest", "vitest"] } },
  { id: "testing-library", name: "Testing Library", category: "Testing", what: "Tests UI components the way a user interacts with them.", match: { npm: ["@testing-library/react"] } },
  { id: "cypress", name: "Cypress / Playwright Test", category: "Testing", what: "End-to-end tests that click through the real app in a browser.", match: { npm: ["cypress", "@playwright/test"] } },
  { id: "pytest", name: "pytest", category: "Testing", what: "The standard Python test runner.", match: { py: ["pytest"] } },
  { id: "typescript", name: "TypeScript", category: "Build & tooling", what: "JavaScript with static types, checked before the code runs.", match: { npm: ["typescript"] } },
  { id: "eslint", name: "ESLint / Prettier", category: "Build & tooling", what: "Linting and formatting: catches mistakes and keeps code style consistent.", match: { npm: ["eslint", "prettier", "@biomejs/biome"] } },
  { id: "dotenv", name: "dotenv", category: "Build & tooling", what: "Loads configuration and secrets from a .env file into environment variables.", match: { npm: ["dotenv"], py: ["python-dotenv"] } },
];

export function normaliseDep(name: string): string {
  return name.trim().toLowerCase().replace(/_/g, "-").replace(/\[.*\]$/, "");
}
