.PHONY: install demo bench redteam test typecheck build verify ui docker docker-demo docker-ui clean

install:
	npm ci

demo:
	npm run demo

bench:
	npm run bench -- --calls 100000

redteam:
	npm run redteam

test:
	npm test

typecheck:
	npm run typecheck

build:
	npm run build

verify: typecheck test build redteam

ui:
	npm run dev

docker:
	docker build -t pramaan .

docker-demo:
	docker run --rm pramaan

docker-ui:
	docker run --rm -p 3000:3000 pramaan node server.js

clean:
	rm -rf .next node_modules coverage benchmarks/results data
