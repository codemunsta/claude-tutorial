# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Guidelines

- Use comments sparingly — only for complex or non-obvious logic.
- Reference `prisma/schema.prisma` to understand the database structure.

## Project Overview

UIGen is an AI-powered React component generator. Users describe components in natural language via a chat interface; Claude generates/edits files using tool calls; a sandboxed iframe renders the live preview using Babel-transformed JSX.

## Commands

```bash
npm run setup        # First-time setup: install deps, generate Prisma client, run migrations
npm run dev          # Start dev server with Turbopack (localhost:3000)
npm run build        # Production build
npm run test         # Run Vitest suite
npm run lint         # Run ESLint
npm run db:reset     # Reset database (destructive)
```

Single test: `npx vitest run <path-to-test-file>`

**Environment:** Copy `.env.example` to `.env`. Set `ANTHROPIC_API_KEY` for real Claude; without it the app falls back to a mock provider that returns hardcoded sample components.

## Architecture

### Request Flow

1. User types in chat → `ChatContext` calls `/api/chat` with message + serialized virtual filesystem
2. `api/chat/route.ts` calls `streamText()` (Vercel AI SDK) with Claude and two tools
3. Claude responds with tool calls → `str_replace_editor` (view/create/edit files) or `file_manager` (delete/rename/list)
4. Tool call results update the `VirtualFileSystem` in `FileSystemContext`
5. `PreviewFrame` transforms changed files via Babel and renders them in a sandboxed iframe

### Key Subsystems

**Virtual Filesystem** (`src/lib/file-system.ts`)
In-memory `Map<path, FileNode>` tree. No disk I/O — all file operations happen here. Serializes to/from JSON for DB persistence. The `FileSystemContext` (`src/lib/contexts/file-system-context.tsx`) wraps this class and exposes it to the component tree.

**AI Tools** (`src/lib/tools/`)
- `str-replace.ts` — `str_replace_editor` tool: view, create, str_replace, insert operations on the virtual filesystem
- `file-manager.ts` — `file_manager` tool: delete, rename, list

**JSX Preview** (`src/lib/transform/jsx-transformer.ts`)
Uses Babel Standalone to transpile JSX/TSX to JS. Builds an import map resolving `@/` paths to blob URLs of the transformed virtual files. Injects React/ReactDOM from CDN. The result is injected into a sandboxed iframe in `PreviewFrame.tsx`.

**LLM Provider** (`src/lib/provider.ts`)
`getLanguageModel()` returns real Anthropic Claude (`claude-haiku-4-5`) if `ANTHROPIC_API_KEY` is set, otherwise a `MockLanguageModel` that returns sample counter/form/card components. Max tool steps: 40 (real) / 4 (mock).

**Auth** (`src/lib/auth.ts`, `src/actions/index.ts`)
JWT (7-day expiry) stored in HTTP-only cookie. Bcrypt password hashing. Auth is optional — anonymous users can generate components, with work tracked in localStorage via `anon-work-tracker.ts`.

**Database** (`prisma/schema.prisma`)
SQLite with Prisma. Two models: `User` and `Project`. Projects store chat history (`messages`) and virtual filesystem state (`data`) as JSON strings. `userId` is optional to support anonymous projects.

### Path Aliases

`@/*` maps to `./src/*` (configured in `tsconfig.json`).

### Component Structure

- `src/app/main-content.tsx` — top-level layout splitting chat panel and preview/editor panel
- `src/components/chat/` — chat UI (messages, input, interface)
- `src/components/editor/` — Monaco-based code editor with file tree
- `src/components/preview/` — sandboxed iframe preview
- `src/components/auth/` — sign-in/sign-up forms
- `src/components/ui/` — shadcn/ui primitives (do not edit generated files)

### System Prompt

`src/lib/prompts/generation.tsx` — controls how Claude generates components. Edit this to change generation behavior, coding style constraints, or available libraries.
