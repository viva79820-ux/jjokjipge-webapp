FROM alpine:3.23

RUN apk add --no-cache bash ca-certificates postgresql17-client aws-cli

COPY backup.sh /usr/local/bin/backup.sh
RUN sed -i 's/\r$//' /usr/local/bin/backup.sh

USER nobody
ENTRYPOINT ["/bin/bash", "/usr/local/bin/backup.sh"]
