.PHONY: install test typecheck lint check build clean help

help:
	@echo "Targets:"
	@echo "  install     install devDependencies"
	@echo "  test        run unit tests"
	@echo "  typecheck   tsc --noEmit"
	@echo "  lint        eslint + publint + attw"
	@echo "  check       lint + typecheck + build + package linters"
	@echo "  build       produce dist/"
	@echo "  clean       remove dist/, dist-test/, packed tarballs"

install:
	npm ci

test:
	npm test

typecheck:
	npm run typecheck

lint:
	npm run lint

check:
	npm run check

build:
	npm run build

clean:
	npm run clean
