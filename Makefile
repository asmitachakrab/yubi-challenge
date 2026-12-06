.PHONY: install demo bench redteam test typecheck build verify ui run demo-image docker docker-demo docker-ui clean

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

verify: typecheck test build redteam bench

ui:
	npm run dev

# The assignment's single execution command: build the lightweight demo
# target and run the end-to-end proof without building the Next.js console.
run:
	docker build --target demo -t pramaan-yubi-demo .
	docker run --rm pramaan-yubi-demo

demo-image:
	docker build --target demo -t pramaan-yubi-demo .

docker:
	docker build --target runner -t pramaan-yubi .

docker-demo:
	docker run --rm pramaan-yubi

docker-ui:
	docker run --rm -p 3000:3000 pramaan-yubi node server.js

clean:
	rm -rf .next node_modules coverage benchmarks/results data
